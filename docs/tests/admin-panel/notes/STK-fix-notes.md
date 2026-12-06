# STK Wave 1 Fix Notes

Branch: `fix/admin-stk-ch` (branched from `claude/magaza-admin-panel-issues-dec719` at `8cfbd06`)

## Tasks Fixed
- **STK-001** (`Status: fixed`) — Aligned `ReceiptsPage`, `ReceiptDetailPage`, `ReceiptLinesTable`, and `ReceiptCostSummary` with the bare API response shapes, flat `supplier_name`/`note`/`sku`/`product_title`/`unit_of_measure` fields, and numeric `additional_costs` (`a71580d`, `4ae9318`, `0d6ae55`).
- **STK-002** (`Status: fixed`) — Fixed `NewReceiptModal` to read the bare `/admin/suppliers` array, read `res.id` from `POST /admin/receipts`, replace the fake receipt-number input with `reference_note`, send `note` and a single numeric `additional_costs` (`a71580d`, `4ae9318`, `0d6ae55`).
- **STK-003** (`Status: fixed`) — Removed private `requireStaffOrAdmin` copies in `stocktakes.ts` and `stocktake-lines.ts`, used shared `middlewares/requireStaffOrAdmin.ts` (returning 500 on profile-query error), replaced `users(name)` with `users(full_name)` and `products(title)`/`categories(name)` with translation tables, and threw on line query errors in `computeStocktakeVariance` (`e5f2edb`, `0d6ae55`).
- **STK-005** (`Status: fixed`) — Validated `POST /admin/stocktakes/:id/opening-costs` (finite `>= 0`, UUIDs, draft opening count, and every submitted `variant_id` must be counted on this stocktake), cleaned up orphaned `stocktake_opening_costs` when a variant's last count line is deleted, loaded saved `stocktake_opening_costs` in `computeStocktakeVariance`, and added opening unit-cost entry, persistence, warning count, and explicit unvalued-count confirmation to `StocktakeVariancePage` (`e5f2edb`, `09b50d1`, `0d6ae55`, plus audit follow-up commit).
- **STK-006** (`Status: fixed`) — Added inline draft line quantity/unit-cost editing (`PATCH /admin/receipts/:id/lines/:lineId`), missing-cost highlights & Post guard, draft receipt header editing (`PATCH /admin/receipts/:id`), and `useConfirm()`-backed draft discard for receipts (`DELETE /admin/receipts/:id`) and stocktakes (`DELETE /admin/stocktakes/:id`) (`4ae9318`, `09b50d1`, `0d6ae55`).
- **STK-007** (`Status: fixed`) — Fixed `SuppliersPage` to read the bare array from `GET /admin/suppliers`, display/search `contact_info` and `notes`, and updated `SupplierModal` to submit only schema fields (`name`, `contact_info`, `notes`, `is_active`) (`a71580d`, `7e46513`, `0d6ae55`).

## Audit Follow-Up Fixes Applied
- **MEDIUM-1 (`stocktakes.ts` + `stocktake-lines.ts`):** `POST /admin/stocktakes/:id/opening-costs` now queries `stocktake_lines` for `stocktake_id = id` and rejects (`400`) any submitted `variant_id` that is not counted in this stocktake. `DELETE /admin/stocktakes/:id/lines/:lineId` now checks whether any lines remain for `(stocktake_id, variant_id)` and deletes any orphaned `stocktake_opening_costs` row (checking `{ error }`).
- **MEDIUM-2 (`stocktakes.ts` resolve):** `POST /admin/stocktakes/:id/resolve` now loads the stocktake first (`404` if missing, `400` if `status !== "draft"`) and verifies `chosen_line_id` (when provided) belongs to `(stocktake_id, variant_id)` (`400` if not found).
- **Status-code cleanups:** `computeStocktakeVariance` now uses `.maybeSingle()` (with fallback for single-only test mocks) so `GET /admin/stocktakes/:id/variance` returns `404` for a missing stocktake instead of `500`. `POST /admin/stocktakes/:id/lines` now returns `404` when the stocktake does not exist and `400` when `status !== "draft"`.

## Cross-Area Tasks (STK Portions Completed; Status Files Intentionally Untouched)
- **API-002** (STK portion completed in `e5f2edb`, `a71580d`):
  - Deleted private `requireStaffOrAdmin` copies in `stocktakes.ts`, `stocktake-lines.ts`, `receipts.ts`, `receipt-lines.ts`, and `suppliers.ts`; updated shared `middlewares/requireStaffOrAdmin.ts` to use `.maybeSingle()` and return `500` on profile-query errors.
  - Replaced `users(name)` with `users(full_name)`, `products(title)`/`products (id, title, ...)` with `products(product_translations(lang_code, title))`, and `categories(name)` in `lib/stocktake-variance.ts` with `product_categories(categories(slug, category_translations(lang_code, title)))`.
  - Did NOT touch `reservations.ts` or `orders.ts` (owned by ORD).
- **API-006** (STK portion completed in `e5f2edb`, `a71580d`):
  - Checked `{ error }` on `goods_receipt_costs` insert/upsert in `receipts.ts` (with draft cleanup on create failure), `goods_receipt_line_costs` insert/upsert in `receipt-lines.ts` (with draft line cleanup on create failure), and `.select("id")` / `.maybeSingle()` row-existence checks (`404`/`409`) across `receipts.ts`, `receipt-lines.ts`, `stocktakes.ts`, `stocktake-lines.ts`, and `suppliers.ts`. Audit rows are written only after writes succeed.

## Tasks Left Open (With Reason)
- **STK-004** and **API-003** (`Status: open`, partially resolved in `e5f2edb`, `a71580d`, `0d6ae55`):
  - **Completed:** All four line mutation handlers (`PATCH`/`DELETE /admin/receipts/:id/lines/:lineId` and `PATCH`/`DELETE /admin/stocktakes/:id/lines/:lineId`) now scope reads, updates, and deletes by parent document ID (`.eq("receipt_id", receiptId)` / `.eq("stocktake_id", stocktakeId)`), verify line membership before upserting `goods_receipt_line_costs`, and return `404` when no row matches. Verified by offline unit tests in `stk-api-routes-guards.test.ts`.
  - **Remaining (Blocked):** Both task files include an acceptance criterion for a defence-in-depth `BEFORE UPDATE OR DELETE` SQL trigger migration on `goods_receipt_lines`, `goods_receipt_line_costs`, and `stocktake_lines` plus live SQL/pgTAP verification. Wave 1 instructions explicitly forbid editing `supabase/migrations/` or running `pnpm db:rebuild`, so the migration and pgTAP test were deferred.

## Blocked / Assumptions / Not Verified
- **Blocked:** SQL trigger migration for STK-004 / API-003 (`supabase/migrations/` is off-limits in Wave 1).
- **Not verified locally:**
  - `api-integration` Vitest project (`pnpm test:integration`) and Playwright E2E specs require live Supabase credentials and a running API server; not run in this bare local checkout.
  - Locale message files (`artifacts/store/src/lib/i18n/messages/*.ts`) were not modified per Wave 1 ownership rules (Wave 2 i18n round owns them); existing `t()` keys were reused and short English helper copy remains for new Wave 1 UX banners/messages until Wave 2 localizes them.
- **Assumptions:**
  - `StocktakeVariancePage` treats `opening_unit_cost === null` as missing (unvalued) while preserving `0` as an explicitly entered value, and requires saving edited opening costs before enabling Post so unsaved edits cannot be silently lost.
  - Untracked pre-existing `docs/inbox/architect-notes-2026-11-18.md` in the worktree was left untouched and uncommitted.

## Tests Added / Changed / Deleted
- **Added:**
  - `artifacts/store/src/__tests__/stk-api-routes-guards.test.ts` (5 tests: `API-002` 500-on-profile-error, `STK-003`/`STK-005` variance error propagation + `full_name` + `product_translations` + `opening_unit_cost`, `STK-004`/`API-003` receipt-line & stocktake-line parent scoping 404, `STK-005` opening-cost validation & `API-006` DB error surfacing)
  - `artifacts/store/src/__tests__/stk-stocktake-audit-guards.test.ts` (4 tests: `opening-costs` uncounted variant / non-draft / non-opening rejection + counted acceptance; `DELETE` stocktake line orphaned `stocktake_opening_costs` cleanup; `resolve` missing 404 / posted 400 / foreign `chosen_line_id` 400; variance & `POST` lines 404 on missing stocktake; `requireStaffOrAdmin` 403 when profile is `null` with no DB error)
  - `artifacts/store/src/__tests__/stk-receipts-ui.contract.test.ts` (3 tests: `STK-001` ReceiptsPage bare array & ReceiptDetailPage bare object + numeric `additional_costs`, `STK-002` NewReceiptModal bare suppliers + exact payload + `res.id`, `STK-006` missing-cost Post guard + inline line cost PATCH + draft discard confirm)
  - `artifacts/store/src/__tests__/stk-suppliers-stocktakes-ui.contract.test.ts` (4 tests: `STK-007` SuppliersPage bare array & `contact_info` search, `STK-007` SupplierModal schema-only payload, `STK-005` StocktakeVariancePage opening-cost save + unvalued-count Post confirmation, `STK-006` StocktakesPage draft discard)
- **Changed:** None
- **Deleted / Renamed / Moved / Weakened:** None

## Migrations Added
- None

## Modern Web Guidance Applied
- **`dialog`**: Migrated `NewReceiptModal` and `SupplierModal` to native `<dialog>` opened via `showModal()` (with a jsdom fallback guard) with `aria-labelledby` pointing to an `<h1>`, `overscroll-contain`, and `backdrop:overflow-hidden backdrop:overscroll-contain` instead of custom overlay divs or body scroll locks.
- **`forms`**: Associated every input/select/textarea with `<label htmlFor>` + `id` + `name`, used `inputMode="decimal"`, `type="button"` on non-submit buttons, `role="alert"`/`role="status"` with `aria-live="polite"`, non-color visual cues (`AlertTriangle` + text) on missing-cost lines, and `!e.nativeEvent.isComposing` guards on Enter-to-save handlers.

## Command Outputs (Real Output)

### `pnpm run typecheck`
```text
> workspace@0.0.0 typecheck C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-STK-Wave-1-Fix-Builder-self-f089b1c7
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck


> workspace@0.0.0 typecheck:libs C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-STK-Wave-1-Fix-Builder-self-f089b1c7
> tsc --build

Scope: 5 of 12 workspace projects
scripts typecheck$ tsc -p tsconfig.json --noEmit
artifacts/mockup-sandbox typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck$ tsc -p tsconfig.json --noEmit
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/store typecheck$ tsc -p tsconfig.json --noEmit
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```

### `pnpm run audit:invariants`
```text
> workspace@0.0.0 audit:invariants C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-STK-Wave-1-Fix-Builder-self-f089b1c7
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
```

### `pnpm test:unit`
```text
> workspace@0.0.0 test:unit C:\Users\user\.gemini\antigravity\worktrees\11751c33-9a77-4588-a417-32900fc3ae8e\subagent-STK-Wave-1-Fix-Builder-self-f089b1c7
> vitest --run --project store-unit --project env-validation

...
 ✓  store-unit  src/__tests__/stk-stocktake-audit-guards.test.ts (4 tests) 3644ms
 ✓  store-unit  src/__tests__/stk-api-routes-guards.test.ts (5 tests) 4583ms
 ✓  store-unit  src/__tests__/stk-receipts-ui.contract.test.ts (3 tests) 1600ms
 ✓  store-unit  src/__tests__/stk-suppliers-stocktakes-ui.contract.test.ts (4 tests) 1666ms

 Test Files  86 passed (86)
      Tests  870 passed (870)
   Start at  10:32:04
   Duration  43.04s (transform 25.57s, setup 0ms, collect 63.87s, tests 82.93s, environment 47.15s, prepare 142.74s)
```
