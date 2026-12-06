# Regenerated database types, and a real `product_specs` table: review notes

Branch `chore/regenerate-db-types`, from `origin/fix/order-admin-notes` (draft #57, stacked on #51).
Reviewer: Claude. Builder: AGY (`gemini-4-hydrogen-high`), prompts `prompts/regenerate-db-types.md` and
`prompts/regenerate-db-types-2.md`. Design: `docs/design-notes/product-specs.md`.

## What changed and why

- **Types** (`4de1008`, `250dcae`): `artifacts/supabase-types/src/database.types.ts` is now the generator's
  output for the local database built from the migrations, run through prettier. No line by hand. The old
  file came from the hosted test project long ago and listed `product_specs` and `otp_codes`, which no
  migration created. `otp_codes` has no code use (renamed to `otp_requests` in `d401f80`).
- **Category link** (`8f6bb4e`): `GET /categories/:slug/products`, `GET /products/:id/related` and the admin
  dashboard's revenue-by-category read `product_categories` instead of `product_specs` `__category` rows.
  On any database built from this repo the old reads returned nothing, so **every category page was empty**.
- **Coupon KPI** (`8f6bb4e`): `DashboardPage` filtered `coupon_usages.used_at`, which does not exist; now
  `created_at`. This was a runtime bug, not a typecheck error (see "Before the fix" below).
- **Audit cast** (`8f6bb4e`): `lib/audit.ts:61` keeps its one cast, retargeted to `NonNullable<Json>` because
  `audit_log.changes` is `not null default '{}'`. Accepted by the orchestrator.
- **Owner decision, 2026-12-04: keep the specs feature** (answer "Saxla"). Migration
  `20261204090000_product_specs.sql` (`7099514`): the table of design §1.1, RLS, `"ProductSpecs: public
  read"` and `"ProductSpecs: admin write"`, grants without `TRUNCATE`. Snapshot `6989b1b`.
- **Routes** (`b27c505`): `GET /products/:id/specs` restored, typed, ordered by `sort_order`, 500 on error.
  The admin create, update and duplicate spec writes check their errors and return 500 before the audit
  and the success response; their five `(admin as any)` casts and `ProductFormPage.tsx:57`'s are gone.
- **Unrequested, accepted:** `PATCH /admin/products/:id` now normalises `req.params.id` like the other
  routes (`artifacts/api-server/AGENTS.md`); the typed `.eq("product_id", id)` rejects `string | string[]`.
- **Docs:** types README (how the file is made), §1.6 of the order-admin-notes design and its notes
  (the `otp_codes` claim), and this file.

## Tests added, changed, renamed or moved

Added:
- `supabase/tests/product_specs.test.sql`, 16 assertions: RLS on; no `TRUNCATE` for `anon` or
  `authenticated`; admin insert, update, delete; `anon` and customer read; `anon` 42501 on insert,
  update, delete; customer 42501 on insert and 0 rows on update and delete; cascade on product delete.
- `artifacts/api-server/tests/product-specs-handler.test.ts`: "returns 500 and does not call writeAudit
  when product_specs insert fails"; "returns 200 and writes an audit entry when product_specs insert
  succeeds".
- `artifacts/api-server/tests/product-specs.integration.test.ts`: "POST /api/admin/products stores specs
  and GET /api/products/:id/specs returns them ordered by sort_order".

Deleted, renamed, moved or weakened: none. `git diff origin/fix/order-admin-notes...HEAD` removes `0`
`it(`/pgTAP assertion lines and adds no `as any`, `@ts-ignore`, `@ts-expect-error`, `.skip(` or `.only(`;
it removes 6 `as any`.

## Command output (trimmed, not summarised)

Generator (CLI 3.4.0), first run, compared with the stage A copy:
```
Target: local stack (127.0.0.1:44322)
gen exit 0
prettier exit 0
IDENTICAL to stage-A genfmt.ts
 1 file changed, 1732 insertions(+), 1064 deletions(-)
```
Before the fix (`pnpm run typecheck` on `4de1008`; store run separately because the recursive run stops first):
```
src/lib/audit.ts(61,9): error TS2322: Type 'Json' is not assignable to type 'NonNullable<Json> | undefined'.
src/routes/categories.ts(27,11): error TS2769: No overload matches this call.
src/routes/categories.ts(29,9): error TS2345: Argument of type '"spec_key"' is not assignable to parameter of type 'never'.
src/routes/categories.ts(30,9): error TS2345: Argument of type '"spec_value"' is not assignable to parameter of type 'never'.
src/routes/categories.ts(32,55): error TS2339: Property 'product_id' does not exist on type 'SelectQueryError<...
src/routes/products.ts(59,11): error TS2769: No overload matches this call.
src/routes/products.ts(61,9): error TS2345: Argument of type '"product_id"' is not assignable to parameter of type 'never'.
src/routes/products.ts(62,9): error TS2345: Argument of type '"spec_key"' is not assignable to parameter of type 'never'.
src/routes/products.ts(66,45): error TS2339: Property 'spec_value' does not exist on type 'SelectQueryError<...
src/routes/products.ts(70,11): error TS2769: No overload matches this call.
src/routes/products.ts(73,9): error TS2345: Argument of type '"spec_key"' is not assignable to parameter of type 'never'.
src/routes/products.ts(74,10): error TS2345: Argument of type '"product_id"' is not assignable to parameter of type 'never'.
src/routes/products.ts(79,60): error TS2339: Property 'product_id' does not exist on type 'SelectQueryError<...
src/routes/products.ts(123,11): error TS2769: No overload matches this call.
src/routes/products.ts(125,9): error TS2345: Argument of type '"product_id"' is not assignable to parameter of type 'never'.
src/routes/products.ts(126,10): error TS2345: Argument of type '"spec_key"' is not assignable to parameter of type 'never'.
src/pages/admin/DashboardPage.tsx(241,15): error TS2769: No overload matches this call.
src/pages/admin/DashboardPage.tsx(243,13): error TS2345: Argument of type '"spec_key"' is not assignable to parameter of type 'never'.
src/pages/admin/DashboardPage.tsx(247,58): error TS2339: Property 'spec_value' does not exist on type 'SelectQueryError<...
src/pages/admin/DashboardPage.tsx(258,49): error TS2339: Property 'product_id' does not exist on type 'SelectQueryError<...
src/pages/admin/DashboardPage.tsx(258,63): error TS2339: Property 'spec_value' does not exist on type 'SelectQueryError<...
```
Second generator run, after the migration: `33 insertions(+)`, the `product_specs` entry only.

`pnpm db:rebuild` (after the migration; writes the snapshot):
```
Store: running pgTAP tests...
Files=10, Tests=121
API: running api-integration and env-validation...
API: running serial tests...
Tests  1210 passed | 5 skipped (1215)
Tests  25 passed (25)
exit 0
```
`pnpm run typecheck`, exit 0:
```
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```
`pnpm test:unit`, exit 0: `Test Files 82 passed (82)`, `Tests 854 passed (854)`.
`pnpm run audit:invariants`, exit 0: `All invariant checks passed.`
`pnpm run docs:index:check`: `All indexes current.`
`pnpm db:rebuild --check`, exit 0 (last tier):
```
Store: checking snapshot...
Files=10, Tests=121
Tests  1210 passed | 5 skipped (1215)
Tests  25 passed (25)
exit 0
```

## Break-once proofs (each restored; `git status` clean, pgTAP `Result: PASS` after)

1. Typecheck catches a removed table: the `product_specs` entry (33 lines) deleted from the types file.
   ```
   src/routes/admin/products.ts(113,50): error TS2769: No overload matches this call.
   src/routes/admin/products.ts(214,54): error TS2769: No overload matches this call.
   src/routes/admin/products.ts(214,83): error TS2345: Argument of type '"product_id"' is not assignable to parameter of type 'never'.
   src/routes/admin/products.ts(220,56): error TS2769: No overload matches this call.
   src/routes/admin/products.ts(285,16): error TS2769: No overload matches this call.
   src/routes/admin/products.ts(285,79): error TS2345: Argument of type '"product_id"' is not assignable to parameter of type 'never'.
   src/routes/admin/products.ts(328,56): error TS2769: No overload matches this call.
   src/routes/admin/products.ts(328,80): error TS2345: Argument of type '{ product_id: any; ... }[]' is not assignable to parame...
   src/routes/products.ts(121,11): error TS2769: No overload matches this call.
   src/routes/products.ts(123,9): error TS2345: Argument of type '"product_id"' is not assignable to parameter of type 'never'.
   src/pages/admin/ProductFormPage.tsx(57,25): error TS2769: No overload matches this call.
   src/pages/admin/ProductFormPage.tsx(59,17): error TS2345: Argument of type '"product_id"' is not assignable to parameter of type 'never'.
   Exit status 2
   ```
2. pgTAP with a public write policy (`create policy ... for all using (true) with check (true)`, local db):
   ```
   # Failed test 13: "customer cannot insert a spec"
   # Failed test 14: "customer update changes 0 rows"
   # Failed test 15: "customer delete changes 0 rows"
   Result: FAIL
   ```
   With `grant truncate on public.product_specs to authenticated`:
   ```
   # Failed test 3: "authenticated has no TRUNCATE privilege on public.product_specs"
   Result: FAIL
   ```
3. Handler test with the update route's insert error check removed (dummy env, mocked client):
   ```
   × returns 500 and does not call writeAudit when product_specs insert fails
     → expected 200 to be 500 // Object.is equality
   Tests  1 failed | 1 passed (2)
   ```
   Restored: `Tests 2 passed (2)`.

## Blocked / Assumptions / Not verified

- **Blocked:** the hosted test project. The migration is not applied there (design §3: the owner's login
  and a new approval). Until it is, an admin save **with specs** returns 500 there instead of dropping them
  silently, and `GET /products/:id/specs` returns 500, which `ProductPage` shows as no specs.
- **Assumption:** there is no production database (`docs/knowledgebase/supabase-projects.md`, "Production:
  there is none (verified 2026-11-11)"). No hosted project was contacted.
- **Not verified:** Playwright E2E. The api-integration, env-validation and serial tiers ran only inside
  `pnpm db:rebuild`, against the local stack; not in CI.
- **Not verified:** the generator's view of view-column nullability (for example
  `product_variant_availability.available_quantity: number | null`) against real data; the code reading
  them already handles `null`.
- **Follow-ups, out of scope:** `routes/migration.ts` (`/admin/migrate`) runs DDL at runtime;
  `stocktakes.ts:83` and `reservations.ts:19` select `users.name`, which does not exist (both `as any`);
  casts now unnecessary at `cart.ts:55-60` and `DashboardPage.tsx:153-154`; the demo scripts
  `fix-category-links.mjs` and `seed-catalog.mjs` still write `__category` rows.
