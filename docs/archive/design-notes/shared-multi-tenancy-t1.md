# Design note — Shared Multi-Tenancy T1 (Schema, `store_id`, FKs, Uniqueness, Numbering, Backfill)

Spec: `docs/archive/tasks/shared-multi-tenancy.md` (§5, §7 T1) · Prior note: `docs/design-notes/shared-multi-tenancy-t0.md`.
Branch: `feat/shared-multi-tenancy-t1` · Date: 2026-12-06.

## 1. Goal & Gate

Add tenant structure and database-enforced tenant integrity across all 53 `public` tables without
breaking single-store operation:
- New tables: `public.stores`, `public.store_domains`, `public.store_counters` (all with RLS
  enabled + explicit policies).
- `store_id uuid NOT NULL` on all 53 existing `public` tables, backfilled to the default store
  (`00000000-0000-4000-8000-000000000001`, `slug = 'default'`, `status = 'active'`).
- Composite `(store_id, id)` (or `(store_id, code)`) unique keys on parent tables and composite
  `(store_id, <fk>)` FKs replacing all 74 `public.*` foreign keys (keeping `users.id → auth.users(id)`).
- Immutable `store_id` `BEFORE UPDATE` trigger on every tenant-owned table.
- All 13 store-scoped unique indexes + composite PKs on `store_settings(store_id, key)`,
  `payment_methods(store_id, code)`, and `UNIQUE (store_id)` on `site_settings`.
- Per-store counter table `store_counters` + `next_store_counter(p_store_id, p_key)` helper
  (replacing `counter_sale_number_seq` in `post_counter_sale` once T2 updates RPCs; sequence kept
  until T2 so existing `post_counter_sale` keeps passing T1's gate).
- **Gate (§7):** Catalog checks pass (`store_id` on every `public` table except `stores`; no
  non-composite `public.*` FK); existing tests (`unit`, `schema-replay`, `integration-e2e`) pass
  with one store.

## 2. Proposed Deviation from Spec §5.5 (Trade-off for Review)

**Keep `DEFAULT '00000000-0000-4000-8000-000000000001'` on `store_id` during T1–T2, and `DROP DEFAULT` in T3.**

- *Why:* Spec §5.5 calls for `ADD COLUMN store_id uuid NOT NULL DEFAULT '<uuid>'` followed by
  `DROP DEFAULT`. However, §7 puts API/RPC rewrites in **T2–T3** while requiring all existing tests
  to pass in **T1**. Dropping the default in T1 would make every existing `INSERT` (31 API routes,
  23 RPCs, `seed:test`, `handle_new_user`, 116 integration suites) fail with `23502`, forcing a
  big-bang T1+T2+T3 branch (which §7 forbids).
- *Safeguard in T1:*
  - `store_id` is still `NOT NULL` with FK to `stores(id)`, composite FKs, and immutable `store_id`
    trigger — cross-store links and store moves are already impossible at the DB level.
  - A pgTAP test in T1 proves `DROP DEFAULT` works cleanly on both empty and filled
    `stock_movements` and `counter_sale_payments` (and rejects NULL `store_id` with `23502`).
  - T3's final migration drops `DEFAULT` on all 53 tables and adds a catalog check that zero
    `store_id` columns retain a `DEFAULT`.

## 3. Non-trivial Rules (Ordinary Flow & Intersections)

1. **Seven `ON DELETE SET NULL` composite FKs (Postgres 17 column-list syntax)**
   - *Ordinary flow:* All 7 existing `ON DELETE SET NULL` FKs (`audit_log.actor_id`,
     `categories.parent_id`, `goods_receipts.supplier_id`, `notifications.user_id`,
     `order_items.product_id`, `order_items.variant_id`, `stocktake_resolutions.chosen_line_id`)
     MUST use Postgres 15+ column-specific syntax:
     `FOREIGN KEY (store_id, actor_id) REFERENCES public.users(store_id, id) ON DELETE SET NULL (actor_id)`.
   - *Intersects:* Plain `ON DELETE SET NULL` on a composite FK tries to null BOTH `store_id` and
     the target column, crashing every parent delete with `23502` because `store_id` is `NOT NULL`.

2. **Immutable `store_id` trigger vs. append-only triggers**
   - *Ordinary flow:* One shared trigger function `public.trg_guard_store_id_immutable()` (`BEFORE
     UPDATE`, `IF NEW.store_id IS DISTINCT FROM OLD.store_id THEN RAISE EXCEPTION ... ERRCODE =
     '42501'`) attached to all 53 tenant-owned tables (plus `store_domains`, `store_counters`).
   - *Intersects:* `stock_movements` and `counter_sale_payments` already block all `UPDATE`s; the
     shared trigger still attaches uniformly so a single catalog check covers every tenant table.

3. **Single-store settings & `payment_methods` PK change**
   - *Ordinary flow:* `store_settings` PK `(key)` → `(store_id, key)`; `payment_methods` PK
     `(code)` → `(store_id, code)` (with `counter_sale_payments.method` FK updated to `(store_id,
     method)`); `site_settings` gets `UNIQUE (store_id)`.
   - *Intersects:* Existing `ON CONFLICT (key)` / `ON CONFLICT (code)` statements in `seed:test` or
     routes must be checked before T1 merges — if any exist, update them to `ON CONFLICT (store_id,
     key)` (or keep a helper) so T1's single-store CI stays 100% green.

4. **Migration layout (one concern per file, all ≤ 200 lines)**
   1. `..._t1_stores_domains_counters.sql` — `stores`, `store_domains`, `store_counters` + RLS +
      default store seed + `next_store_counter(p_store_id, p_key)` + `trg_guard_store_id_immutable()`.
   2. `..._t1_add_store_id_columns.sql` — `ADD COLUMN store_id uuid NOT NULL DEFAULT '...'` +
      `REFERENCES public.stores(id)` + immutable trigger on all 53 tables (looped cleanly in a
      deterministic `DO` block over the explicit 53-table array so it is concise, auditable, and
      under 120 lines).
   3. `..._t1_store_scoped_uniqueness.sql` — PK updates (`store_settings`, `payment_methods`,
      `site_settings`), 13 store-scoped unique indexes, and `(store_id, id)` unique constraints on
      all parent tables referenced by the 74 `public.*` FKs.
   4. `..._t1_composite_foreign_keys.sql` — replace all 74 `public.*` FKs with composite
      `(store_id, ...)` FKs (using `ON DELETE SET NULL (<col>)` for the 7 nullable FKs).
   5. `supabase/tests/t1_tenant_schema.test.sql` — pgTAP suite proving: every `public` table except
      `stores` has `store_id uuid NOT NULL` + immutable trigger; zero non-composite `public.*` FKs;
      cross-store FK insert refused (`23503`); `store_id` update refused (`42501`); two stores can
      hold identical slugs/SKUs/coupons/phones/numbers; `ON DELETE SET NULL (<col>)` preserves
      `store_id`; `DROP DEFAULT` succeeds on filled append-only tables.
   6. Regenerate `supabase/schema.snapshot.txt` via `pnpm db:rebuild --skip-api`.

## 4. Blocked / Assumptions / Not verified

- **Blocked:** None.
- **Assumptions:** Default store UUID `00000000-0000-4000-8000-000000000001` is deterministic across
  local, CI, and test project.
- **Not verified yet:** Whether any existing route or `seed:test` uses `ON CONFLICT (key)` on
  `store_settings` or `ON CONFLICT (code)` on `payment_methods` (will grep and verify before
  writing migration 3).

## 5. Tests deleted, renamed, moved or weakened

None.

## 6. Real Command Output (T1 prep)

- `node .../t1-catalog.mjs` on `main` (`66db654`):
  - `Tables (53)`, `Total FKs: 75` (`1` `auth.*` FK + `74` `public.*` FKs)
  - `ON DELETE SET NULL FKs (7)`: `audit_log.actor_id`, `categories.parent_id`,
    `goods_receipts.supplier_id`, `notifications.user_id`, `order_items.product_id`,
    `order_items.variant_id`, `stocktake_resolutions.chosen_line_id`.
