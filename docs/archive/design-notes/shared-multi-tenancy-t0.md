# Design note — Shared Multi-Tenancy T0 (Spike & Architecture)

Spec: `docs/archive/tasks/shared-multi-tenancy.md` (§4, §5, §6, §7, §12).
Branch: `feat/shared-multi-tenancy-t0` · Date: 2026-12-06 · **Verdict: GO on §4.2 (`store_api` + signed JWT).**

## 1. T0 Spike Results (Local Postgres 17 + PostgREST + GoTrue + Hosted Docs)

All four T0 spikes passed against a fresh local Supabase stack (`pnpm exec supabase start` +
`db reset --no-seed`, CLI 3.4.0, `127.0.0.1:44321`):

| Spike | What was tested | Result |
|---|---|---|
| **1. `store_api` role & JWT (§4.2)** | `CREATE ROLE store_api NOLOGIN NOINHERIT NOBYPASSRLS; GRANT store_api TO authenticator;` + RLS `store_id = jwt_store_id()`. Unfiltered `GET /rest/v1/...` with Store A JWT, Store B JWT, missing-claim JWT, expired JWT, cross-store `POST`, own-store `POST` | **PASS.** Store A/B each see only own row without `WHERE`; missing `store_id` returns 0 rows (Invariant 3); expired returns `401`; cross-store `POST` refused (`403` / `42501`); own-store `POST` returns `201`. |
| **2. `request.headers` RLS (§4.3)** | `anon` `SELECT` via safe UUID parser on `current_setting('request.headers', true)::jsonb->>'x-store-id'`; `authenticated` `SELECT` via user store ignoring header | **PASS.** `anon` + Store A header → Store A only; missing header → 0 rows; malformed `not-a-uuid` → `200` + 0 rows (no 500); `authenticated`(Store A) + forged Store B header → Store A only. |
| **3. Email-only Auth users (§4.1)** | GoTrue `POST /auth/v1/admin/users` omitting `phone`, using `<digits>+<store_id>@phoneauth.internal` + `app_metadata: { store_id, phone }`, plus `generate_link(magiclink)` | **PASS.** Two users for `+994559998877` coexist with distinct UUIDs and empty `auth.users.phone`; `generate_link(magiclink)` returns `200` with `hashed_token`. |
| **4. Append-only backfill (§5.5)** | `ALTER TABLE ... ADD COLUMN store_id uuid NOT NULL DEFAULT '<uuid>'; ALTER COLUMN store_id DROP DEFAULT;` on `stock_movements` and `counter_sale_payments` (both empty and filled, after proving `UPDATE` is blocked by append-only triggers) | **PASS.** Fast metadata-only backfill skips `BEFORE UPDATE` triggers; existing rows read `<uuid>`; post-drop insert without `store_id` fails with `23502`. *(Note: in a single-tx test with deferred constraint triggers on `counter_sale_payments`, run `SET CONSTRAINTS ALL IMMEDIATE;` before `ALTER TABLE`.)* |

### Hosted Supabase support confirmed (current docs, 2026-12-06)
- **Asymmetric JWT Signing Keys (recommended over legacy HS256 secret):** Generate an `ES256` key
  (`supabase gen signing-key --algorithm ES256`) and import it into **Project Settings → JWT
  Signing Keys** as a **Standby key**. Its public JWK is served via `/.well-known/jwks.json`, so
  PostgREST verifies API-minted `store_api` JWTs (`alg: "ES256"`, matching `kid`, 60s TTL) while
  Supabase Auth keeps signing user tokens with its own active key — clean key separation and
  zero-downtime rotation. Local dev uses `signing_keys_path` in `supabase/config.jsonc` (or HS256
  fallback in local tests).
- **Custom Postgres role:** `GRANT store_api TO authenticator` is officially supported by Supabase
  PostgREST; PostgREST executes `SET LOCAL ROLE store_api` from the JWT `role` claim.
- **`request.headers` GUC:** Supported in PostgREST (Data API). Not populated in Storage/Realtime,
  which aligns with §6 (public buckets + write policies scoped by `<store_id>/...` from
  `current_store_id()`).

## 2. Updated Surface Audit (2026-12-06 vs. spec's 2026-11-30 count)

Measured on `main` (`b3e43e2`) via `supabase/schema.snapshot.txt` and `git grep`:
- **Tables:** 53 (was 51; added `order_admin_notes`, `product_specs`) · **Policies:** 97 (was 92)
- **`SECURITY DEFINER` functions:** 23 (was 20; added `decrement_order_stock`, `set_order_status`,
  `update_reservation_price`) · **Views:** 3 (`product_variant_availability`,
  `product_variant_public_availability` lack `security_invoker`; `reservations_view` has it)
- **Sequences:** 1 (`counter_sale_number_seq`) · **Non-PK unique indexes:** 25
- **Codebase:** 31 API files call `getAdminSupabase()` (463 `.from(`, 31 `.rpc(`); 44 store files
  have 77 `.from(` calls.

## 3. Non-trivial Rules (Ordinary Flow & Intersections)

1. **`store_api` role + short-lived JWT (§4.2)**
   - *Ordinary flow:* API middleware resolves store (from verified user's `users.store_id` for
     authenticated routes, or verified host → `store_domains` for public routes), mints a 60s
     `store_api` JWT with `{ role: "store_api", store_id }`, and creates a request-scoped Supabase
     client. Every query is RLS-enforced in Postgres; a missing filter returns 0 rows.
   - *Intersects:* Replaces `getAdminSupabase()` everywhere except a short, invariant-checked
     allow-list (auth/OTP bootstrap, `store_domains` lookup, store provisioning, control-plane sync).
     `service_role` keeps `BYPASSRLS` only for that allow-list.

2. **Anonymous `x-store-id` header vs. signed-in `current_store_id()` (§4.3)**
   - *Ordinary flow:* Storefront resolves `store_id` from host via API bootstrap and attaches
     `x-store-id` to anon PostgREST requests. `anon` policies check `store_id = header_store_id()`;
     `authenticated` policies check `store_id = current_store_id()` (reading `public.users.store_id`
     for `auth.uid()`). A signed-in user's store always wins; forged headers have zero effect.
   - *Intersects:* `product_variant_public_availability` is currently an owner-rights view without
     `security_invoker` (M2c). In T2 it must filter by `CASE WHEN auth.uid() IS NOT NULL THEN
     current_store_id() ELSE header_store_id() END` (or be converted if grants allow) and pass the
     view isolation matrix.

3. **Per-store email-only Auth users & `handle_new_user` (§4.1)**
   - *Ordinary flow:* OTP verify creates/finds Auth user by synthetic email
     `<digits>+<store_id>@phoneauth.internal` with `raw_app_meta_data = { store_id, phone }` and no
     `auth.users.phone`. `handle_new_user()` reads `raw_app_meta_data->>'store_id'` only (never
     `raw_user_meta_data`), verifies the store exists in `public.stores`, sets `search_path = ''`,
     and raises an exception if missing/invalid.
   - *Intersects:* `find_auth_user_by_phone(p_phone)` becomes `find_auth_user_by_phone(p_store_id,
     p_phone)` (or queries by synthetic email). Standing CI/local test users (`+994550000001`,
     `+994550000002`) in `scripts/db/api-tests.mjs` and `scripts/db/ci-bootstrap-local.mjs` must
     scope to the default test store.

4. **Unique indexes & composite FKs (§5.2–5.3)**
   - *Ordinary flow:* Of 25 non-PK unique indexes, **13 become store-scoped** (`(store_id, ...)`):
     `brand_entries(lower(name))`, `categories(slug)`, `counter_sales(sale_number)`,
     `coupons(code)`, `goods_receipts(receipt_number)`, `pages(slug)`, `product_variants(sku)`,
     `products(sku)`, `products(slug)`, `reservations(reservation_number)`,
     `stocktakes(is_opening_count) WHERE ...`, `stocktakes(stocktake_number)`, `users(phone)`.
     **12 stay parent-scoped** (`category_translations`, `coupon_usages`, `page_translations`,
     `product_images`, `product_option_types`, `product_option_values`, `product_translations`,
     `product_variants(product_id) WHERE is_default`, `size_guides(category_id)`,
     `variant_barcodes` x2, `wishlists`) because their parent FK already enforces `(store_id, parent_id)`.
   - *Intersects:* Single-store tables change PKs: `store_settings(store_id, key)`,
     `payment_methods(store_id, code)`, `site_settings` gets `UNIQUE (store_id)`.
     `counter_sale_number_seq` is replaced by a `store_counters (store_id, key, last_value)` row
     locked with `FOR UPDATE` inside `post_counter_sale`.

## 4. Slice Plan & Effort Estimate (T1–T5, per §7 & §10.3)

| Slice | Scope | Est. Effort |
|---|---|---|
| **T1** | `stores`, `store_domains`, `store_counters`, `store_id` + backfill on all 53 tables, composite FKs, 13 store-scoped unique indexes, immutable `store_id` trigger, catalog check | 2–3 sessions |
| **T2** | Per-store Auth + `handle_new_user`, `store_api` role, `current_store_id()`, `is_store_admin(store_id)`, rewrite 97 RLS policies, update 23 `SECURITY DEFINER` RPCs + 3 views + storage policies, DB isolation matrix | 3–4 sessions |
| **T3** | Store-context middleware, ES256 `store_api` JWT minter, migrate 31 API files off `getAdminSupabase()`, route-derived isolation matrix, `getAdminSupabase()` allow-list invariant | 3–4 sessions |
| **T4** | Storefront runtime store resolution (drop `VITE_STORE_NAME`), `x-store-id` header, scoped query-cache/rate-limits/CORS, two-host E2E | 2 sessions |
| **T5** | Idempotent resumable store creation across control plane + store DB, smoke test, independent security audit (§8) | 2–3 sessions |

## 5. Blocked / Assumptions / Not verified

- **Blocked:** None for T0/T1. Platform domain (§10.4) is needed by T4.
- **Assumptions:** First store UUID in T1 backfill will be a deterministic constant UUID for the
  existing default store (matching control plane's `stores.id` when synced).
- **Not verified:** Live hosted `ES256` Standby key import + PostgREST verification on
  `jcvsnoiacrknzejouxah` (verified in official Supabase docs and locally with HS256; will be
  smoke-tested on the hosted test project before T3 merges). Vercel wildcard domain limits (§12).

## 6. Tests deleted, renamed, moved or weakened

None.

## 7. Real Command Output (T0 Spikes)

```
=== T0 SPIKE 1 & 2 ===
  PASS: store_api JWT(Store A) sees only Store A without WHERE filter
  PASS: store_api JWT(Store B) sees only Store B without WHERE filter
  PASS: store_api JWT without store_id claim sees 0 rows (Invariant 3)
  PASS: expired store_api JWT rejected with HTTP 401
  PASS: store_api JWT(Store A) cross-store INSERT refused (403 / 42501)
  PASS: store_api JWT(Store A) own-store INSERT allowed (201)
  PASS: anon with x-store-id=Store A sees only Store A rows
  PASS: anon with no x-store-id header sees 0 rows
  PASS: anon with malformed x-store-id returns 200 + 0 rows (no 500)
  PASS: authenticated(Store A) with forged x-store-id=Store B still sees only Store A
=== T0 SPIKE 3 ===
  PASS: Store A email-only Auth user created (id=337a0f01-..., phone='')
  PASS: Store B email-only Auth user created for SAME phone (id=20899133-..., phone='')
  PASS: generate_link(magiclink) works for per-store email-only user (200)
=== T0 SPIKE 4 ===
  CASE_A_EMPTY_OK
  CASE_B_FILLED_OK
```
