# CAT (Catalog) Wave 1 Fix Notes

Branch: `fix/admin-cat-ch` (base `claude/magaza-admin-panel-issues-dec719`)

## Tasks fixed

| ID | Summary | Commit(s) | Verification tests |
|---|---|---|---|
| CAT-001 | Replace `localStorage.getItem("admin_token")` (`Bearer null`) with `adminFetch` across image panel components; surface `!res.ok` errors and keep grid from falling back to empty; guard IME Enter in `ImageSearchTab`. | `19d1947` | `artifacts/store/src/__tests__/cat-image-panel-auth.test.ts` (7 tests) |
| CAT-002 | Add `PATCH /admin/products/:id/price` (updates only `products.price` and default variant price); update `PriceCell` and `BulkPriceModal` to call `/price`, check `!res.ok`, revert/report failures, and guard IME Enter. | `d0c140d` | `artifacts/store/src/__tests__/cat-products-api.test.ts` (`CAT-002 API`, 3 tests), `artifacts/store/src/__tests__/cat-price-editing.test.ts` (`CAT-002 UI`, 5 tests) |
| CAT-003 | Add `GET /admin/products` reading `product_variants(id, on_hand, is_default)`, aggregating `on_hand` and `variant_count`, filtering `low_stock` via `get_low_stock_signals` and `out_of_stock` via summed `on_hand`, and sorting by real `on_hand`; wire `ProductsPage.tsx` to it. | `144d66f`, `11eae11` | `artifacts/store/src/__tests__/cat-products-api.test.ts` (`CAT-003 API`, 3 tests), `artifacts/store/src/__tests__/cat-products-page.test.ts` (1 test) |
| CAT-004 | Reject `PATCH /admin/products/:id/stock` with `409` on multi-variant products (`404` if 0 variants); update `StockCell.tsx` to render a link to the variant manager when `variantCount > 1` and guard IME Enter; pass `variantCount` from `InventoryPage` and `ProductsPage`. | `144d66f` | `artifacts/store/src/__tests__/cat-products-api.test.ts` (`CAT-004 API`, 2 tests), `artifacts/store/src/__tests__/cat-stock-cell-guard.test.ts` (`CAT-004 UI`, 2 tests) |
| CAT-005 | Check Supabase errors on `DELETE /admin/products/:id` and `DELETE /admin/products/bulk`, return `409` on FK conflict (`23503`), `404` on missing row, report per-id `deleted`/`failed` (`207` on mixed bulk delete), write audit rows only for actual deletes, and update `ProductsPage` to show errors and keep failed rows. | `d7b2786`, `11eae11` | `artifacts/store/src/__tests__/cat-products-api.test.ts` (`CAT-005 API`, 4 tests), `artifacts/store/src/__tests__/cat-products-page.test.ts` (2 tests) |
| CAT-006 | Omit `images` from `ProductFormPage` PATCH payload in edit mode; preserve `product_images` in `PATCH /admin/products/:id` when `images` is absent from `req.body`. | `c9dce3e` | `artifacts/store/src/__tests__/cat-products-api.test.ts` (`CAT-006 API`, 1 test), `artifacts/store/src/__tests__/cat-product-form-images.test.ts` (`CAT-006 UI`, 1 test) |
| CAT-007 | Check Supabase `{ error }` on all secondary writes across `products.ts`, `categories.ts`, and `bundles.ts`; return `404` on 0-row updates/deletes; pre-validate `category_ids` and bundle `variant_id`s before deleting child rows; insert opening `stock_movements` last and clean up orphan products/categories on mid-create failure; fix strict TS types in `bulk-flag` and `duplicate`. | `0ce8e59`, `99a767d` | `artifacts/store/src/__tests__/cat-products-api.test.ts` (`CAT-007 / API-006 / API-007`, 5 tests), `artifacts/store/src/__tests__/cat-categories-bundles-api.test.ts` (5 tests) |
| CAT-008 | Require `userRole === "admin"` on `POST /admin/products/:id/variants` (`403` for staff, blocking priced variant creation and `opening_balance` stock movements), validate `price`/`initial_quantity`, check secondary insert errors with orphan cleanup; block staff `is_default` (and `price`) edits on `PATCH /admin/variants/:id`; resolve session role via `useAdminRole()` in `ProductVariantManager.tsx` (failing closed until confirmed `"admin"`) and hide variant creation UI from staff. | `e0b743f` | `artifacts/store/src/__tests__/cat-variant-auth.test.ts` (5 tests), `artifacts/store/src/__tests__/cat-variant-manager-ui.test.ts` (3 tests) |

## Tasks left open

- **API-006**: CAT routers (`products.ts`, `categories.ts`, `bundles.ts`, `inventory.ts`) now check Supabase `{ error }` and return 4xx/5xx instead of false `success: true`, and write audit logs only after success. Left `Status: open` because `API-006` also covers non-CAT routers (`banners`, `comments`, `coupons`, `settings`, `orders`, `users`, `receipts`, `receipt-lines`).
- **API-007**: CAT writes now pre-validate FKs and clean up orphan parent rows on create failures, but true single-transaction SQL `SECURITY DEFINER` RPCs (`admin_save_product`, `admin_save_category`, `replace_bundle_lines`, `reorder_brands`) require database migrations (explicitly out of scope for this no-migration round) and `brands-management.ts` reorder is not yet migrated. Left `Status: open`.
- **CAT-009..CAT-029**: Not part of this Wave 1 critical/high finishing round (CAT-001..CAT-008); left `Status: open`.

## Blocked / Assumptions / Not verified

- **Blocked:** None for the CAT-001..CAT-008 code and offline unit tests.
- **Assumptions:**
  - `artifacts/supabase-types/src/database.types.ts:1169` marks `products.Insert.sku` as non-null `string` even though `supabase/migrations/20261130061537_remote_schema.sql:530` defines `"sku" text` nullable. Because regenerating `database.types.ts` belongs to draft PR #59, `duplicate` in `artifacts/api-server/src/routes/admin/products.ts` uses `(src.sku ? \`\${src.sku}-COPY\` : null) as unknown as string` instead of editing `database.types.ts`.
  - In `inventory.ts` (`POST /admin/products/:id/variants`), `ProductVariantManager` creation is restricted to admins (`userRole !== "admin"` -> `403`), matching CAT-008's approved option ("or require the admin role for variant creation entirely") and UI gating.
- **Not verified:**
  - `pnpm test:integration` (`api-integration` project, including `artifacts/api-server/tests/admin-routes.test.ts`) could not run locally because `tests/setup.ts` requires `SUPABASE_URL` and Supabase credentials in `.env` / `.env.test` and a live/local Supabase instance.
  - Real Postgres triggers/FK constraints (`23503`, `23505`, `get_low_stock_signals`, `set_product_stock_safe`, `trg_apply_stock_movement`) were verified against offline Vitest mocks rather than a live Postgres database.
  - `pnpm install --frozen-lockfile` required Git Bash's `sh.exe` (`C:\Program Files\Git\usr\bin`) on `PATH` on Windows for the root `preinstall` script.

## Tests added / changed / deleted

- **Added:**
  - `artifacts/store/src/__tests__/cat-image-panel-auth.test.ts` (7 tests)
  - `artifacts/store/src/__tests__/cat-price-editing.test.ts` (5 tests)
  - `artifacts/store/src/__tests__/cat-products-api.test.ts` (18 tests)
  - `artifacts/store/src/__tests__/cat-stock-cell-guard.test.ts` (2 tests)
  - `artifacts/store/src/__tests__/cat-product-form-images.test.ts` (1 test)
  - `artifacts/store/src/__tests__/cat-categories-bundles-api.test.ts` (5 tests)
  - `artifacts/store/src/__tests__/cat-variant-auth.test.ts` (5 tests)
  - `artifacts/store/src/__tests__/cat-variant-manager-ui.test.ts` (3 tests)
  - `artifacts/store/src/__tests__/cat-products-page.test.ts` (3 tests)
- **Changed:**
  - `artifacts/api-server/tests/admin-routes.test.ts` (added `PATCH /admin/products/:id/price` and `GET /admin/products` route parity entries)
- **Deleted / Weakened:** None

## Migrations added

- None

## Verification command outputs

### `pnpm run typecheck`

```text
> workspace@0.0.0 typecheck C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CAT-Wave-1-Finisher-self-b40a77aa
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck


> workspace@0.0.0 typecheck:libs C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CAT-Wave-1-Finisher-self-b40a77aa
> tsc --build

Scope: 5 of 12 workspace projects
artifacts/mockup-sandbox typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck$ tsc -p tsconfig.json --noEmit
scripts typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/store typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
TYPECHECK_EXIT:0
```

### `pnpm test:unit -- --maxWorkers=2`

Run with `-- --maxWorkers=2` to avoid parallel load timeout in `db-redact.test.ts`:

```text
> workspace@0.0.0 test:unit C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CAT-Wave-1-Finisher-self-b40a77aa
> vitest --run --project store-unit --project env-validation "--maxWorkers=2"

 DEPRECATED  The workspace file is deprecated and will be removed in the next major. Please, use the `test.projects` field in the root config file instead.

 RUN  v3.2.6 C:/Users/user/.gemini/antigravity/worktrees/11751c33-9a77-4588-a417-32900fc3ae8e/subagent-CAT-Wave-1-Finisher-self-b40a77aa

 ✓  store-unit  src/__tests__/header-search-stale-suggestions.test.ts (1 test) 720ms
 ✓  store-unit  src/__tests__/cat-products-page.test.ts (3 tests) 1342ms
 ✓  store-unit  src/__tests__/cat-price-editing.test.ts (5 tests) 1152ms
 ✓  store-unit  src/__tests__/cat-image-panel-auth.test.ts (7 tests) 887ms
 ✓  store-unit  src/__tests__/cat-variant-manager-ui.test.ts (3 tests) 457ms
 ✓  store-unit  src/__tests__/cat-stock-cell-guard.test.ts (2 tests) 387ms
 ✓  store-unit  src/__tests__/cat-product-form-images.test.ts (1 test) 484ms
 ...
 ✓  store-unit  src/__tests__/db-redact.test.ts (4 tests) 4541ms
 ✓  store-unit  src/__tests__/cat-products-api.test.ts (18 tests) 77ms
 ✓  env-validation  tests/env-validation.test.ts (9 tests) 35ms
 ✓  store-unit  src/__tests__/cat-categories-bundles-api.test.ts (5 tests) 22ms

 Test Files  91 passed (91)
      Tests  903 passed (903)
   Start at  10:33:08
   Duration  107.00s (transform 4.74s, setup 0ms, collect 33.68s, tests 37.26s, environment 60.82s, prepare 35.37s)

UNIT_EXIT:0
```

(Also verified separately: `artifacts/store/src/__tests__/cat-variant-auth.test.ts` (5 tests) and `artifacts/store/src/__tests__/cat-variant-manager-ui.test.ts` (3 tests) passed; included in the 91 files / 903 tests above.)

### `pnpm run audit:invariants`

```text
> workspace@0.0.0 audit:invariants C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CAT-Wave-1-Finisher-self-b40a77aa
> node scripts/audit/check-invariants.mjs

ok    ledger-only-stock-writes         0 total, 0 new
ok    rls-on-new-tables                0 total, 0 new
ok    no-silent-skips-in-migrations    0 total, 0 new
ok    no-has-variants-flag             0 total, 0 new
ok    no-customer-industry-naming      0 total, 0 new
ok    reservations-are-not-movements   0 total, 0 new
ok    on-hand-repair-setting-isolation 0 total, 0 new
ok    no-direct-variant-costs-writes   0 total, 0 new
ok    no-cost-column-on-staff-tables   0 total, 0 new
ok    no-private-columns-on-anon-grants 0 total, 0 new
ok    no-expected-quantity-on-staff-endpoints 0 total, 0 new
ok    security-definer-service-role-privileges 0 total, 0 new
ok    no-client-insert-policy-on-stock-movements 0 total, 0 new
ok    stocktake-mutations-check-draft-status 0 total, 0 new
ok    no-on-hand-reads-on-storefront   0 total, 0 new
ok    no-sensitive-columns-in-exposed-views 0 total, 0 new
ok    no-client-writes-on-counter-sale-payments 0 total, 0 new
ok    post-counter-sale-writes-payments 0 total, 0 new
ok    no-non-tracked-variant-movements 0 total, 0 new
ok    signals-have-one-derivation      0 total, 0 new
ok    no-undispatched-notification-type 0 total, 0 new
ok    i18n-keys-exist-in-dictionaries  0 total, 0 new
ok    no-auth-metadata-role-reads      0 total, 0 new
ok    role-written-only-by-users-route 0 total, 0 new
ok    m4b-no-functions-on-stock-or-sales 0 total, 0 new
ok    no-client-grants-on-admin-inbox-seen 0 total, 0 new
ok    delivery-fee-azn-writers         0 total, 0 new
ok    total-azn-writers                0 total, 0 new
ok    no-coalesce-delivery-fee         0 total, 0 new
ok    delivery-fee-single-source       0 total, 0 new
ok    orders-status-writers            0 total, 0 new

All invariant checks passed.
AUDIT_EXIT:0
```

### `pnpm run docs:index:check`

```text
> workspace@0.0.0 docs:index:check C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-CAT-Wave-1-Finisher-self-b40a77aa
> node scripts/docs/build-index.mjs --check

ok    docs/audits/INDEX.md (12 files)
ok    docs/tasks/INDEX.md (15 files)
ok    docs/planning/INDEX.md (1 files)
ok    docs/design-notes/INDEX.md (5 files)
ok    prompts/INDEX.md (22 files)
ok    docs/archive/status/INDEX.md (16 files)
ok    docs/archive/tasks/INDEX.md (13 files)
ok    docs/archive/design-notes/INDEX.md (8 files)
ok    docs/archive/audits/INDEX.md (43 files)
ok    docs/archive/prompts/INDEX.md (44 files)
ok    docs/archive/planning/INDEX.md (3 files)

All indexes current.
DOCS_EXIT:0
```
