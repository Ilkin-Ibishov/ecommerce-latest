# QA-API Validation Fixes Notes (`claude/qa-validation`)

## Changes (one commit each)
1. **SF-02/AD-01** (`8eef5b3`): Enforced finite `price > 0` and `original_price > 0` (when set) in `artifacts/api-server/src/routes/admin/schemas.ts` (`CreateProductSchema` / `UpdateProductSchema`), returning `400 { error }` via `validate()`. Updated `artifacts/store/src/pages/admin/ProductFormPage.tsx` so only the price input sets `min={0.01}`, `step={0.01}`, and `required`, with localized error key `Admin.ProductForm.invalidPrice` in `az.ts`, `en.ts`, `ru.ts`. Added unit tests (`artifacts/store/src/__tests__/admin-product-price-validation.test.ts`) and integration tests (`artifacts/api-server/tests/admin-products-price.integration.test.ts`). No OpenAPI spec change was required because `/admin/products` uses co-located Zod schemas in `routes/admin/schemas.ts`.
2. **SF-02** (`68bb327`): Filtered out `price <= 0` in public product queries (`HomePage.tsx` including `is_deal_of_day`, `ProductsPage.tsx`, `SearchPage.tsx`, `RecentlyViewed.tsx`, `routes/categories.ts`, `routes/products.ts`, `routes/search.ts`, `routes/orders.ts`). Unified cart item validation in `artifacts/store/src/lib/cart/validation.ts` so `addItem` and `localStorage` reload validation agree, disabled/ignored `price <= 0` across all add-to-cart entry points, and added `CartLoadNotice` (`Toast.cartItemsRemoved` in `az.ts`, `en.ts`, `ru.ts`) when invalid items are removed on reload. Added unit tests in `artifacts/store/src/__tests__/sf02-public-cart-and-listings.test.ts`.
3. **MB-01/AD-06** (`e26d3cd`): Created shared zero-dependency package `@workspace/color-contrast` (`lib/color-contrast/src/index.ts`). Updated `validateColors` in `artifacts/api-server/src/routes/site-settings.ts` and `validateSettings`/`SettingsPage.tsx` (`Admin.Settings.lowTextContrast` in `az.ts`, `en.ts`, `ru.ts`) to reject `text` vs `background` contrast `< 4.5:1` with field-level/inline localized error. Updated `applyColors` in `artifacts/store/src/lib/settings/theme-engine.ts` to fall back `--foreground` to `"220 20% 10%"` when stored `text` vs `background` contrast is `< 3:1`. Added unit tests in `artifacts/store/src/__tests__/color-contrast.test.ts`, `theme-engine.test.ts`, `site-settings-validation.test.ts`, `settings-validation.property.test.ts`, and `theme-engine.property.test.ts`.
4. **SF-07** (`67c24c0`): Replaced the unbounded `select=brand` browser query in `ProductsPage.tsx` with `GET /api/products/brands` in `artifacts/api-server/src/routes/products.ts` (bounded `.limit(1000)` scan, `price > 0`, deduplicated sorted response capped at `limit <= 200`). Added unit tests in `artifacts/store/src/__tests__/sf07-product-brands.test.ts`.

## Blocked / Assumptions / Not verified
- **Blocked**:
  - `pnpm test:integration` (live `api-integration` suite, including `artifacts/api-server/tests/admin-products-price.integration.test.ts`) could not run locally because Supabase credentials, local Postgres, and a running API server on `:5000` are not present in this environment.
  - `pnpm --filter @workspace/store run build` (`vite build`) is blocked on Windows because `pnpm-workspace.yaml` excludes `@tailwindcss/oxide-win32-x64-msvc` (Linux x64 target only).
- **Assumptions**:
  - For SF-07 (`GET /api/products/brands`), Supabase PostgREST has no `SELECT DISTINCT` without a SQL view or RPC migration. Without a migration, the route bounds the scan to `1000` rows (`.order("brand").limit(1000)`) and caps distinct returned brands to `200`. A shop exceeding 1000 SKUs where a single brand dominates the first 1000 alphabetically ordered rows would need a future SQL RPC/view migration for true database-side `SELECT DISTINCT`.
  - For SF-02/AD-01, `/admin/products` is not in `lib/api-spec/openapi.yaml` (it uses `artifacts/api-server/src/routes/admin/schemas.ts`), so no OpenAPI spec edit or Orval codegen was needed.
  - For MB-01/AD-06, `@workspace/color-contrast` uses pure TypeScript math with no external npm dependencies and was linked into `pnpm-lock.yaml` via `pnpm install --offline --ignore-scripts` (skipping the POSIX `sh` preinstall check on Windows).
- **Not verified**:
  - Live `pnpm test:integration` (`api-integration`) against Supabase/Postgres and running Express server (CI `.github/workflows/test.yml`).
  - Playwright component (`test:ct`) and E2E (`test:e2e`) suites and Linux Vite production bundle (`@workspace/store build`).
  - Under Windows default parallel worker count, `pnpm test:unit` hit 1 transient 5000ms test timeout on `src/__tests__/stk-wave2c-medium.test.ts` (144/145 files, 1113/1114 tests); running the exact same projects with `--maxWorkers=2` passed 145/145 files (1114/1114 tests) with 0 failures.

## Tests deleted, renamed or weakened
None.

Existing tests updated to match intentional requirement changes (assertions preserved/strengthened):
- `artifacts/store/src/__tests__/cat-wave2c-medium.test.ts`: updated `ProductFormPage` empty-price alert assertion from `/greater than 0/i` to `"Admin.ProductForm.invalidPrice"` because `ProductFormPage` now uses `t("Admin.ProductForm.invalidPrice")` (and that test mocks `useI18n` as `t: (k) => k`).
- `artifacts/api-server/tests/settings-validation.property.test.ts`: constrained `validColorPaletteArb` to `hslContrastRatio(text, background) >= 4.5` so the valid-palette property matches the new `validateColors` contract, and added a property test asserting `< 4.5:1` palettes are rejected.
- `artifacts/store/src/lib/settings/theme-engine.property.test.ts`: constrained `validColorPalette` to `hslContrastRatio(text, background) >= 3` so the verbatim-application property matches the new `< 3:1` fallback contract, and added a property test asserting `--foreground` falls back to `"220 20% 10%"` when `< 3:1`.
- `artifacts/store/src/__tests__/cart-validation.test.ts`: replaced copied `isValidCartItem` helper with import of the production `isValidCartItem` and `partitionCartItems` from `@/lib/cart/validation`; all 25 assertions unchanged.

## Command Output

### `pnpm run typecheck`
```text
> workspace@0.0.0 typecheck C:\Users\user\Documents\wt-qa-api
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck

> workspace@0.0.0 typecheck:libs C:\Users\user\Documents\wt-qa-api
> tsc --build

Scope: 4 of 12 workspace projects
scripts typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/store typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```

### `pnpm test:unit` and `--project store-unit --project env-validation --maxWorkers=2`
Default `pnpm test:unit` (Windows parallel workers):
```text
 FAIL  |store-unit| src/__tests__/stk-wave2c-medium.test.ts > STK-013 & STK-014: Stocktake counting locks, recount safety, and blind lines > hides Fix/Recount on foreign lines for staff and scopes GET /admin/stocktakes/:id
Error: Test timed out in 5000ms.
 Test Files  1 failed | 144 passed (145)
      Tests  1 failed | 1113 passed (1114)
   Duration  207.08s
```
`pnpm exec vitest --run --project store-unit --project env-validation --maxWorkers=2`:
```text
 ✓ |store-unit| src/__tests__/stk-wave2c-medium.test.ts (6 tests) 5762ms
   ✓ STK-013 & STK-014: Stocktake counting locks, recount safety, and blind lines > hides Fix/Recount on foreign lines for staff and scopes GET /admin/stocktakes/:id  4525ms
...
 Test Files  145 passed (145)
      Tests  1114 passed (1114)
   Start at  23:57:34
   Duration  412.57s
```
`pnpm exec vitest --run --project env-validation`:
```text
 ✓ |env-validation| tests/env-validation.test.ts (9 tests) 26ms
 Test Files  1 passed (1)
      Tests  9 passed (9)
```
Offline mocked/pure `api-integration` site-settings tests (with dummy `SUPABASE_*` / `SESSION_SECRET` env vars):
```text
 ✓ |api-integration| tests/site-settings-validation.test.ts (23 tests) 20ms
 ✓ |api-integration| tests/settings-validation.property.test.ts (19 tests) 287ms
 Test Files  2 passed (2)
      Tests  42 passed (42)
```

### `pnpm run audit:invariants`
```text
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
ok    no-raw-req-body-destructure      0 total, 0 new

All invariant checks passed.
```

### `pnpm run docs:index`
```text
ok    docs/audits/INDEX.md (0 files)
ok    docs/tasks/INDEX.md (9 files)
ok    docs/planning/INDEX.md (1 files)
ok    docs/design-notes/INDEX.md (2 files)
ok    docs/archive/tasks/INDEX.md (19 files)
ok    docs/archive/design-notes/INDEX.md (16 files)
ok    docs/archive/audits/INDEX.md (58 files)
ok    docs/archive/admin-panel/INDEX.md (79 files)
ok    docs/archive/planning/INDEX.md (3 files)

0 index file(s) written.
```

### `pnpm --filter @workspace/api-server run build`
```text
  dist\index.mjs                   3.6mb
  dist\pino-worker.mjs           153.4kb
  dist\pino-file.mjs             142.1kb
  dist\pino-pretty.mjs           114.6kb
  dist\thread-stream-worker.mjs    7.3kb
  ...and 5 more output files...

Done in 4022ms
```
