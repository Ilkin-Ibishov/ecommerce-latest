# CAT (Catalog) Wave 1 Fix Notes

Branch: `fix/admin-cat-ch` (base `claude/magaza-admin-panel-issues-dec719`)

## Tasks fixed

| ID | Summary | Commit(s) | Verification tests |
|---|---|---|---|
| CAT-001 | Replace `localStorage.getItem("admin_token")` (`Bearer null`) with `adminFetch` across image panel components; surface `!res.ok` errors and keep grid from falling back to empty; guard IME Enter in `ImageSearchTab`; check `sort_order` re-indexing errors on `DELETE /admin/products/:id/images/:imageId`. | `19d1947`, `766431d` | `cat-image-panel-auth.test.ts` (7 tests), `cat-image-delete-api.test.ts` (1 test) |
| CAT-002 | Add `PATCH /admin/products/:id/price` (updates default `product_variants.price` with `.select("id")` first so `404` aborts before `products.price` is touched); update `PriceCell` and `BulkPriceModal` to call `/price`, check `!res.ok`, reject negative/non-finite prices and `<= 0%` or `>= 100%` discounts visibly (`role="alert"`), snapshot targets on open and keep failed items for retry without calling `onComplete()` until success (refreshing on close after partial success), and guard IME Enter. | `d0c140d`, `766431d`, `f11df33` | `cat-products-price-stock-api.test.ts` (3 price tests), `cat-price-editing.test.ts` (4 tests), `cat-bulk-price-modal.test.ts` (4 tests) |
| CAT-003 | Add `GET /admin/products` reading `product_variants(id, on_hand, is_default)`, aggregating `on_hand` and `variant_count`, filtering `low_stock` via `get_low_stock_signals` and `out_of_stock` via summed `on_hand`, and sorting by real `on_hand`; wire `ProductsPage.tsx` to it. | `144d66f`, `11eae11`, `766431d` | `cat-products-list-api.test.ts` (3 tests), `cat-products-page.test.ts` (1 stock display test) |
| CAT-004 | Reject `PATCH /admin/products/:id/stock` with `409` on multi-variant products (`404` if 0 variants); update `StockCell.tsx` to render a link to the variant manager when `variantCount > 1` and guard IME Enter; pass `variantCount` from `InventoryPage` and `ProductsPage`. | `144d66f` | `cat-products-price-stock-api.test.ts` (2 stock tests), `cat-stock-cell-guard.test.ts` (2 tests) |
| CAT-005 | Check Supabase errors on `DELETE /admin/products/:id` and `DELETE /admin/products/bulk`, return `409` on FK conflict (`23503`), `404` on missing row, report per-id `deleted`/`failed` (`207` on mixed bulk delete), write audit rows only for actual deletes, and update `ProductsPage` to show errors and keep failed rows. | `d7b2786`, `11eae11` | `cat-products-delete-api.test.ts` (4 tests), `cat-products-page.test.ts` (2 delete tests) |
| CAT-006 | Omit `images` from `ProductFormPage` PATCH payload in edit mode; preserve `product_images` in `PATCH /admin/products/:id` when `images` is absent from `req.body`. | `c9dce3e` | `cat-products-write-api.test.ts` (1 image preservation test), `cat-product-form-images.test.ts` (1 test) |
| CAT-007 | Check Supabase `{ error }` on all secondary writes across `products.ts`, `categories.ts`, `bundles.ts`, and `product-images.ts`; return `404` on 0-row updates/deletes/bulk-flag (skipping audit); restrict `lang_code` to `az|ru|en` and reject duplicate `lang_code`s, duplicate image `url`s, duplicate bundle `variant_id`s, and unknown FK references before deleting child rows; treat missing `product_specs` (`42P01`/`PGRST205`) as `[]` in duplicate; insert opening `stock_movements` last and clean up orphan rows on mid-create failure; remove all `as unknown as` double-casts in `products.ts`. | `0ce8e59`, `99a767d`, `3efe5d2`, `766431d` | `cat-products-write-api.test.ts` (5 tests), `cat-products-create-dup-api.test.ts` (3 tests), `cat-categories-api.test.ts` (4 tests), `cat-bundles-api.test.ts` (3 tests), `cat-image-delete-api.test.ts` (1 test), `cat-products-page.test.ts` (bulk-flag 404 test) |
| CAT-008 | Require `userRole === "admin"` on `POST /admin/products/:id/variants` (`403` for staff, blocking priced variant creation and `opening_balance` stock movements), validate `price`/`initial_quantity`, check secondary insert errors with orphan cleanup; block staff `is_default` (and `price`) edits on `PATCH /admin/variants/:id` and verify variant existence (`404` if missing) even when `updates` is empty; resolve session role via `useAdminRole()` in `ProductVariantManager.tsx` (failing closed until confirmed `"admin"`) and hide variant creation UI from staff. Express API + UI layer is fixed; the pre-existing PostgREST `"Variants: staff insert/update"` RLS policy hardening requires a SQL migration (tracked for the migration pass). | `e0b743f`, `766431d` | `cat-variant-auth.test.ts` (3 tests), `cat-variant-patch-auth.test.ts` (3 tests), `cat-variant-manager-ui.test.ts` (3 tests) |

## Tasks left open

- **API-006**: CAT routers (`products.ts`, `categories.ts`, `bundles.ts`, `inventory.ts`, `product-images.ts`) now check Supabase `{ error }` and return 4xx/5xx instead of false `success: true`, and write audit logs only after success. Left `Status: open` because `API-006` also covers non-CAT routers (`banners`, `comments`, `coupons`, `settings`, `orders`, `users`, `receipts`, `receipt-lines`).
- **API-007**: CAT writes now pre-validate translations, duplicate image URLs, duplicate bundle variants, and FKs before deleting child rows and clean up orphan parent rows on create failures, but true single-transaction SQL `SECURITY DEFINER` RPCs (`admin_save_product`, `admin_save_category`, `replace_bundle_lines`, `reorder_brands`) require database migrations (out of scope for this no-migration round) and `brands-management.ts` reorder is not yet migrated. Left `Status: open`.
- **CAT-009..CAT-029**: Not part of this Wave 1 critical/high finishing round (CAT-001..CAT-008); left `Status: open`.

## Blocked / Assumptions / Not verified

- **Blocked:** None for the CAT-001..CAT-008 Express API, UI, and offline unit tests.
- **Assumptions:**
  - `artifacts/supabase-types/src/database.types.ts:1152,1169` types `products.Row.sku` and `products.Insert.sku` as `string` while `supabase/migrations/20261130061537_remote_schema.sql:530` defines `"sku" text` nullable. Using the inferred `productRes.data` directly (`const dupSku = src.sku ? \`\${src.sku}-COPY\` : src.sku`) preserves runtime `null` without `as unknown as` casts while leaving `database.types.ts` untouched for PR #59.
  - Hardening the pre-existing PostgREST `"Variants: staff insert/update"` RLS policy on `product_variants` (which currently allows staff direct PostgREST writes) requires a SQL migration and is tracked for the migration pass.
- **Not verified:**
  - `pnpm test:integration` (`api-integration` project, including `artifacts/api-server/tests/admin-routes.test.ts`) could not run locally because `tests/setup.ts` requires `SUPABASE_URL` and Supabase credentials in `.env` / `.env.test` and a live/local Supabase instance.
  - Real Postgres triggers/FK constraints (`23503`, `23505`, `get_low_stock_signals`, `set_product_stock_safe`, `trg_apply_stock_movement`) were verified against offline Vitest mocks rather than a live Postgres database.
  - `pnpm install --frozen-lockfile` required Git Bash's `sh.exe` (`C:\Program Files\Git\usr\bin`) on `PATH` on Windows for the root `preinstall` script.

## Tests added / changed / deleted

All CAT test files are <= 200 lines (max 141 lines; `cat-products-api.test.ts` and `cat-categories-bundles-api.test.ts` were split into focused files with all existing test cases preserved and new adversarial audit coverage added):
- **Added / Split (`artifacts/store/src/__tests__/`):**
  - `cat-image-panel-auth.test.ts` (7 tests, 117 lines)
  - `cat-image-delete-api.test.ts` (1 test, 66 lines)
  - `cat-price-editing.test.ts` (4 tests, 77 lines)
  - `cat-bulk-price-modal.test.ts` (4 tests, 141 lines)
  - `cat-products-price-stock-api.test.ts` (5 tests, 141 lines)
  - `cat-products-list-api.test.ts` (3 tests, 127 lines)
  - `cat-products-delete-api.test.ts` (4 tests, 115 lines)
  - `cat-products-write-api.test.ts` (5 tests, 125 lines)
  - `cat-products-create-dup-api.test.ts` (3 tests, 128 lines)
  - `cat-products-page.test.ts` (4 tests, 92 lines)
  - `cat-stock-cell-guard.test.ts` (2 tests, 81 lines)
  - `cat-product-form-images.test.ts` (1 test, 116 lines)
  - `cat-categories-api.test.ts` (4 tests, 115 lines)
  - `cat-bundles-api.test.ts` (3 tests, 96 lines)
  - `cat-variant-auth.test.ts` (3 tests, 105 lines)
  - `cat-variant-patch-auth.test.ts` (3 tests, 92 lines)
  - `cat-variant-manager-ui.test.ts` (3 tests, 96 lines)
- **Changed:**
  - `artifacts/api-server/tests/admin-routes.test.ts` (added `PATCH /admin/products/:id/price` and `GET /admin/products` route parity entries)
- **Deleted / Weakened:** None (umbrella files `cat-products-api.test.ts` and `cat-categories-bundles-api.test.ts` were split verbatim + expanded into the focused files above; no test cases were removed or weakened).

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

 ✓  store-unit  src/__tests__/db-redact.test.ts (4 tests) 2791ms
 ✓  store-unit  src/__tests__/cat-products-write-api.test.ts (5 tests) 44ms
 ✓  store-unit  src/__tests__/cat-products-price-stock-api.test.ts (5 tests) 24ms
 ✓  store-unit  src/__tests__/cat-products-delete-api.test.ts (4 tests) 24ms
 ✓  store-unit  src/__tests__/cat-products-list-api.test.ts (3 tests) 17ms
 ✓  store-unit  src/__tests__/cat-products-create-dup-api.test.ts (3 tests) 23ms
 ✓  store-unit  src/__tests__/cat-bundles-api.test.ts (3 tests) 23ms
 ✓  env-validation  tests/env-validation.test.ts (9 tests) 38ms
 ✓  store-unit  src/__tests__/cat-bulk-price-modal.test.ts (4 tests) 1443ms
 ✓  store-unit  src/__tests__/cat-products-page.test.ts (4 tests) 2264ms
 ✓  store-unit  src/__tests__/cat-image-panel-auth.test.ts (7 tests) 1001ms
 ✓  store-unit  src/__tests__/cat-price-editing.test.ts (4 tests) 756ms
 ✓  store-unit  src/__tests__/cat-product-form-images.test.ts (1 test) 509ms
 ✓  store-unit  src/__tests__/cat-variant-manager-ui.test.ts (3 tests) 660ms
 ✓  store-unit  src/__tests__/cat-stock-cell-guard.test.ts (2 tests) 543ms
 ...

 Test Files  99 passed (99)
      Tests  913 passed (913)
   Start at  10:53:01
   Duration  145.03s (transform 6.00s, setup 0ms, collect 49.48s, tests 36.94s, environment 78.97s, prepare 52.05s)

UNIT_EXIT:0
```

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
