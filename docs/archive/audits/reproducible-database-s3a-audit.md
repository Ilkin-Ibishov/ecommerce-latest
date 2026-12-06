# Audit: phase/reproducible-database (slice S3a)
Spec: `docs/tasks/reproducible-database.md`   Reviewed: 0533ee3   Date: 2026-11-30

## Verdict
**FIX** — no lost security fix was found and the four migrations do what they say. But the baseline
leaves out a column the admin panel uses, two checker changes hide real violations, and the catalog
used to prove "equal schema" cannot see several kinds of object.

Database: local PostgreSQL 17.12 (the notes say 17.11), rebuilt by the orchestrator with
`db reset --no-seed`. No database query was made before that rebuild was confirmed. Every write to
`postgres` was rolled back; the three scratch databases were dropped. Nothing hosted was contacted.

## Findings

### 1. `orders.admin_notes` is used; without it, saved order notes are lost and the UI says "saved"  [severity: major]
- Where: `artifacts/api-server/src/routes/admin/orders.ts:235` (write), `artifacts/store/src/pages/admin/OrderDetailPage.tsx:104` (read),
  `supabase/migrations/20261130061537_remote_schema.sql:373` (`orders`, no such column), design note line 68, spec line 23 ("read by no code").
- Scenario: an admin saves a note. The route ignores the update error, writes an `update_order_notes`
  audit row and returns `{ success: true }`. The page ignores the response and shows "saved". On reload the note is gone.
- Reproduced (SQL, as `service_role`): `ERROR: column "admin_notes" of relation "orders" does not exist`. Route and page: by reading.
- Violates: spec §4, which asks for a verdict on every difference and names this column. The verdict
  rests on a false fact. The notes never mention `admin_notes` (0 matches), though design note §4 says "say so".
- **Introduced** for databases built from the repository: `20260605114453` creates the column and the
  baseline drops it. On the test project the failure is **older** (per spec §1, not checked here).

### 2. The `is_admin` exemption lets a broken `is_admin` pass  [severity: major]
- Where: `scripts/audit/check-invariants.mjs:396`. It skips by bare name: any file, schema, arguments or body.
- Scenario A: a migration sets `is_admin()` to `SELECT true`. Scenario B: `is_admin(uuid) RETURNS void`,
  `SECURITY DEFINER`, updates `users.role` and is granted to `anon`.
- Reproduced, each migration scanned alone: `origin/main` **CAUGHT** both; HEAD **MISSED** both. HEAD also misses both with the full tree.
- Reproduced impact of A (rolled back): rows of `goods_receipts` a shopper could delete: 0 before, 1 after.
- Violates: the check's own rule (line 366). Exempt only the known signature and body.
- **Introduced.**

### 3. The archive hides missing REVOKEs in the baseline  [severity: major]
- Where: `check-invariants.mjs:54-55` (`rel()` maps the archive into `supabase/migrations/`), with the
  `roles` state kept across files (`if (!roles.has(name))`).
- Scenario: a fresh database never runs the archive, but the checker replays it first. Each function the
  archive already closed still counts as closed when the baseline creates it with default EXECUTE.
- Reproduced on a scratch copy, with all 19 client `REVOKE ALL ON FUNCTION` lines deleted from the baseline:
  ```
  archive present | removed 19 REVOKEs from the baseline | exit 0 | definer hits 0
  archive absent  | removed 19 REVOKEs from the baseline | exit 1 | definer hits 15
  ```
- Violates: design note §5, "Every check is run against the baseline before merge". For this check, that
  run could not see a missing REVOKE. The notes' eight-statement trial did not include this case. The
  committed baseline is correct (ACLs compared below). Start the role state afresh at the baseline.
- **Introduced.** Related and **older**: with the full tree, `DROP FUNCTION` + `CREATE` of `post_counter_sale`
  and a new `rebuild_on_hand` overload both pass, because state is kept by bare name and survives `DROP`.

### 4. `catalog.sql` claims "equal output means equal schema", which is false  [severity: major]
- Where: `scripts/db/catalog.sql:2`. The notes use it to prove parity; spec §5 also plans it for drift detection.
- Scenario: someone changes the hosted database by hand in one of the ways below, and the output stays identical.
- Reproduced: each change made in a rolled-back transaction, output compared byte for byte.
  - **Invisible:** `GRANT CREATE ON SCHEMA public TO anon`; a rule that discards every `stock_movements`
    insert (`DO INSTEAD NOTHING`); a definer function for `anon` in another schema; a table without RLS
    in another schema; event triggers (so `ensure_rls`, a known difference, cannot appear); publication
    membership; domains; replica identity.
  - **Seen:** a table grant (control), a function owner change, a `NOT VALID` constraint, a disabled trigger.
  - Column order is invisible too, but the file says so.
- Violates: spec §5, the listing "is how S3a proves the baseline equals what is tested, and how S3c later detects drift".
- No such drift is known to exist on the hosted project. These kinds were never compared, and the
  identical output before and after the reset does not cover them either.
- **Introduced.**

### 5. Generated SQL still gets past several checks  [severity: minor]
- Where: `check-invariants.mjs`, "readable" SQL and the checks' own patterns. The notes tried eight statements and
  say so. Each case below was one new migration added to the full tree.
- Reproduced. **MISSED** by HEAD:
  - Definer check: pg_dump `RETURNS "void"` with `GRANT ALL … TO "anon"`; no `RETURNS` (OUT parameters);
    `BEGIN ATOMIC`; `PROCEDURE`; `ALTER FUNCTION … SECURITY DEFINER`; `ON ALL FUNCTIONS IN SCHEMA`; `ON ROUTINE`.
    For `… TO anon WITH GRANT OPTION`, only an unrelated check fired.
  - A pg_dump trigger function (`RETURNS "trigger"`) swallows the function after it: the open `evil` was reported as `trgx`.
  - RLS: `leak` without RLS passes if `leak_lines` enables it. `DISABLE ROW LEVEL SECURITY` also passes.
    Without `ensure_rls`, `anon` read 1 row from a new table without RLS (reproduced). Never rely on that trigger.
  - Ledger policy: unquoted policy name; `ON "stock_movements"` without a schema.
  - Views: `security_invoker=false` (both styles), `security_barrier`, `SET (security_invoker=false)`,
    `RESET`, column grants, and no explicit grant (default privileges).
  - Private columns: `GRANT ALL`, multi-privilege lists, `GRANT SELECT("cost")`. The first two are normal CLI output.
  - Column checks (staff cost, expected quantity, industry naming): `ALTER TABLE` and `ADD COLUMN` on
    separate lines. Staff cost also misses a column inside `CREATE TABLE`.
  - Track stock: CLI `name (` with a space, or `public.trg_apply_stock_movement`.
  - Also: `GRANT TRUNCATE` on payments; default privileges to `anon`; inbox grant to `PUBLIC`;
    `SET "stock" =`; `COALESCE("orders"."delivery_fee_azn", …)`.
- Violates: the reason given for `readableSql` ("generated SQL would pass unread") is only partly fixed.
- **Older.** With each migration scanned alone, `main` misses all of these too. On that run, the two
  `is_admin` cases (finding 2) were HEAD's only new misses, and HEAD caught 11 more cases than `main`.

### 6. Several security mutations pass the pgTAP tests  [severity: minor]
- Where: `supabase/tests/`. Each mutation and its test file ran in one rolled-back transaction. All
  four unmutated controls passed; 10 of 19 mutations were caught. These 9 **SURVIVED**:
  - `on_hand_repair.test.sql:17`, "a direct on_hand update is refused", runs as `postgres`. It still passes
    if the guard lets `authenticated` or `service_role` write `on_hand`.
  - No test notices `rebuild_on_hand` or `recompute_variant_cost` being granted to `anon, authenticated`.
  - The insert guard has no test for an admin, for the repair setting, or for `pg_trigger_depth()`. So the
    migration's "every role … with no bypass" is only partly tested.
  - Removing the `goods_receipt` zero-division guard from `20261130070200` (one of the guards it restores) passes.
  - If the staff UPDATE policy on receipts loses its three conditions, the tests still pass, although the
    test header says only `post_goods_receipt()` may write those fields. Staff could then forge them by updating a draft.
- Violates: `supabase/AGENTS.md`, "Test database behaviour with pgTAP". Today's behaviour is correct (see below).
- **Introduced** (new tests).

### 7. Keeping the live `search_products` is right, but it fails on ordinary searches  [severity: minor]
- Where: baseline lines 2741-2767; caller `artifacts/store/src/pages/storefront/SearchPage.tsx:45`.
- Scenario: a shopper searches `kofta blue`. Reproduced as `anon`: `ERROR: syntax error in tsquery: "kofta blue:*"`.
  The same error class occurs with a trailing space, parentheses, or an empty string. Single words work.
- The page falls back to a title-only `ilike` (by reading), so word order matters and descriptions are not searched.
- The verdict stands, but not for the reason given. The archived `20260603183548` cannot replace the function
  (`cannot change return type of existing function`). After a `DROP`, it fails when called: `column pt.search_vector does not exist`.
- Violates: spec §4: a version that is kept needs its reason. The notes give only "newer" and omit this fault. **Older.**

### 8. Tests of "current" `schema.sql` now read a frozen file  [severity: minor]
- Where: `allow-negative-stock` and the `m2c-reservations-*` files that read `schema.sql` (for example `view-security`).
- Scenario: a later migration changes an object they cover. Until this branch, `schema.sql` was the hand-kept
  current schema (last content change 2026-11-07), so editing it could fail them. Now nothing can.
- By reading. All tests still run; none was deleted or skipped, and migration-file tests lose nothing.
  The checker does catch a `reservations_view` recreated without `security_invoker` (reproduced).
- Violates: design note §5, "repointing a path weakens nothing here … one fixed, already-committed
  migration"; `schema.sql` was not one. The notes' "weakened: none" repeats this. **Introduced.**

## Checked and found sound
- **Renames:** 80 `R100`. The 80 blob hashes in the archive equal those on `origin/main`.
- **Baseline comparison:** I replayed the archived chain in scratch databases and compared `catalog.sql`
  output with the rebuilt database. I also ran a text-only comparison, and finished both before reading the verdict table.
  - A: the chain as written. B: policies dropped before each file that creates them, so the latest text
    wins over `IF NOT EXISTS`. C: as B, but from the pre-M1 `schema.sql` (525a6bf), so later
    `schema.sql` copies could not hide stricter tables, constraints or functions.
  - Within what the catalog sees (finding 4), RLS flags, indexes, views with options, enums, grants (table,
    column, function, sequence, default) and storage policies are equal, apart from the differences listed here.
    All shared function bodies match apart from comments, whitespace and `public.` qualifiers.
  - Differences found: `admin_notes` (finding 1); `comments_own_insert` (`Comments: own insert` has the
    same check); `Pages: admin all` (same rule); the equivalent `CHECK`; `pgcrypto` in `public` (from my
    stub); the `product-images` bucket (hosted only); and the new insert guard.
    In A only, the baseline's receipt policy is **stricter** (as `20261130070000` intends).
    In C only, the replay also has two old integer overloads (`decrement_stock_safe`, `increment_stock`),
    which are unsafe and rightly absent, and lacks the `products` search trigger (`brand` was added later).
  - "Same rule" for Pages holds. The Stocktakes and `store_settings` policies match in all three replays.
    The `auth.users` trigger and `site-assets` bucket match.
  - Replay limits: `auth` and `storage` were stubs. `schema.sql` cannot run as committed (`$` where `$$` is
    needed), so I fixed only that in a scratch copy. One of its statements still failed (`site_settings`
    missing), and some migration statements failed on existing objects, the `search_products` return type
    or (in C) the missing `brand` column. Failing statements were logged and the replay continued.
- **`rls_auto_enable` / `ensure_rls`:** no reason found to add it. Its origin is still unproven, as the notes
  say; the design note's "platform-created" is not proof. See findings 4 and 5.
- **Migrations:** `20261130070100` differs from its source only by `public.`; `20261130070200` only by one
  missing comment line. The policy has the same conditions as `20261104100000`.
- **Insert guard:** every variant insert my search found in the API routes and tests uses 0. I found no upsert.
- **Bypasses tried (reproduced):** staff are refused a direct `on_hand` update, the same through
  `ON CONFLICT DO UPDATE` or `MERGE`, a forged movement, and `set_variant_stock_safe`. Admins are refused
  a movement insert and a variant with stock. The `increment_stock` call stopped at "Variant not found",
  so it proves nothing. Raw SQL as `authenticated` **can** set the repair setting and then update `on_hand`,
  or `TRUNCATE` the ledger. I found no API route to either; the notes already cover `TRUNCATE`.
  An admin token can insert a `posted` receipt (older; the archived policy allows it).
- **Repair path:** `rebuild_on_hand` locks the variant before summing, so under READ COMMITTED a concurrent
  movement is not lost (by reading; no two-session test). The setting it leaves on (in the notes) is set only
  when it repairs something. Only `service_role` and the owner can run it. No application caller was found.
- **Definers:** `anon` can execute only `is_admin` and two trigger functions. The insert guard's trigger
  function is revoked from clients, and staff can still insert variants.
- **Missing from both chains (older, outside S3a):** by static scan, code uses `product_specs`,
  `coupon_usages.used_at`, `product_images.created_at` and `users.name`. `product_specs` appears nowhere in `supabase/`.

## Checks run
typecheck: exit 0   tests: `pnpm test:unit` exit 0, 79 files, 801 tests passed   audit:invariants: exit 0, "All invariant checks passed."
pgTAP (`pnpm exec supabase test db`, local): exit 0, `Files=4, Tests=27, Result: PASS`; no rows left behind.

## Not checked
- api-integration and E2E (not allowed), and the HTTP route in finding 1.
- The hosted project: schema, history, data, the applied migrations, and the origin of `ensure_rls`.
- Two-session concurrency, and the migrations on a database that already has rows (only an empty build was used).
- Baseline differences in the kinds the catalog cannot see. The replay compared catalogs, so it has the same gaps.
- `config.jsonc`, the lockfile changes, and the unfinished S3a work that was out of scope.
