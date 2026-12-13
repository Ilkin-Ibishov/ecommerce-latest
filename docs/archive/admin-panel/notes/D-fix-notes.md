# Admin Fix Round D Notes — a11y-and-ux

Branch: `claude/admin-fix-d-a11y-and-ux`

## Tasks Fixed

| ID | Status | Summary | Commit |
|---|---|---|---|
| SHL-013 | fixed | Already fixed prior to Round D in `8543e49` (`SortableHeader.tsx` uses `<button type="button">` inside `<th aria-sort=...>`, `SearchInput.tsx` uses `t("Admin.Common.search")` + `aria-label` + clear button `type="button"`). | `8543e49` |
| SHL-014 | fixed | `AdminLayout.tsx`: single `<aside>` rendered once, `inert` on closed mobile drawer (`isMobile && !sidebarOpen`) and on main content while open (`isMobile && sidebarOpen`), focus moved to close button on open and returned to menu button on close, Escape-to-close, `aria-expanded` / `aria-controls` on menu button, `aria-label` on `<nav>`, `aria-current="page"` on active links, skip-to-content link (`#admin-main`), and translated `openMenu`/`closeMenu`/`skipToContent` keys. | `8cd43b8` |
| CNT-018 | fixed | Rebuilt `ConfirmDialog.tsx` on `@/components/ui/dialog`; rebuilt `BannersPage.tsx` modal on native `<dialog>` (`showModal()`); associated labels via `htmlFor`/`id` in `AddStaffModal.tsx`, `AuditPage.tsx`, `BannersPage.tsx`, `SettingsPage.tsx`, `IdentityContactTab.tsx`, `DeliveryTab.tsx`; added `role="tablist"`/`role="tab"`/`aria-selected` on `SettingsPage.tsx`; added `aria-label` to icon buttons/checkboxes in `BannersPage.tsx` and `CommentsPage.tsx`. | `b214f65` |
| CNT-019 | fixed | Added `artifacts/store/src/lib/hooks/useUnsavedChanges.ts` (`beforeunload` + in-app `/admin` link & `confirmDiscard` guard via `useConfirm()`/`<ConfirmDialog>`) and wired into `SettingsPage.tsx`, `PageEditorPage.tsx`, and `BannersPage.tsx` modal. | `b214f65` |
| CAT-018 | fixed | `artifacts/api-server/src/routes/admin/bundles.ts` (`GET /admin/bundles` selects product translations) and `BundlesPage.tsx` (`saving` guard, `loading` + empty states, `Aktiv et` reactivation + Edit for inactive bundles, `useConfirm()` + `<ConfirmDialog>`, product-title line labels). | `ec35b00` |
| CAT-022 | fixed | `ProductsPage.tsx`, `BulkBar.tsx`, `CategoriesPage.tsx`, `ProductFormPage.tsx` (labelled checkboxes, icon buttons, and inputs); `BrandsPage.tsx` & `VariantMovementHistoryModal.tsx` rebuilt on `@/components/ui/dialog`; `ImageGrid.tsx` keyboard move-left/right buttons and focus-visible delete/reorder controls. (`BulkPriceModal.tsx` and `ProductVariantManager.tsx` were already fixed prior to Round D.) | `ec35b00` |
| CAT-029 | fixed | `ProductFormPage.tsx` tracks initial vs current form snapshot and wires `useUnsavedChanges(dirty)` + `<ConfirmDialog>` (skipping guard during save navigation). | `ec35b00` |
| ORD-020 | fixed | `CouponsPage.tsx` (`aria-label` on close, `aria-pressed` on status toggle), `ReservationsPage.tsx` (`type="search"` + `aria-label`), `AgedReservationsList.tsx` (`aria-label` on threshold select, refresh button, release reason), `OrderDetailPage.tsx` (`htmlFor`/`id` on delivery fee, `aria-label` on status select and admin notes, `aria-expanded` + `aria-controls` on notifications disclosure). (`CreateDepositModal.tsx` and `ReservationsPage.tsx` payment `<Dialog>` were already fixed prior to Round D.) | `37d4425` |
| STK-020 | fixed | `NewStocktakeModal.tsx` & `StocktakeTypoModal.tsx` rebuilt on `@/components/ui/dialog` with labelled inputs; `ReceiptScannerBar.tsx` & `StocktakeCountPage.tsx` labelled inputs/buttons/back link; `ReceiptsPage.tsx`, `SuppliersPage.tsx`, `StocktakesPage.tsx` added `aria-pressed` on status filter buttons. (`NewReceiptModal.tsx`, `SupplierModal.tsx`, `ReceiptLinesTable.tsx`, `StocktakeRecentLines.tsx` were already fixed prior to Round D.) | `b600309` |
| STK-021 | fixed | `ReceiptDetailPage.tsx`: `lineBusy` in-flight guard on `handleAddLine` / `handleDeleteLine`, `useConfirm()` + `<ConfirmDialog>` on `handleDeleteLine`, `@/components/ui/dialog` reversal modal using `Admin.Receipts.confirmReverse` / `reasonPlaceholder` / `reversalReasonRequired` instead of `window.prompt`, and `disabled:opacity-50` on Reverse button. (`SuppliersPage.tsx`, `StocktakeVariancePage.tsx`, `StocktakeCountPage.tsx` already used `useConfirm()`/`<ConfirmDialog>`.) | `b600309` |

## Tasks Left Open
None.

## Shared Files Touched (Merge Conflict Awareness)
- `artifacts/store/src/lib/i18n/messages/en.ts`, `az.ts`, `ru.ts` (added `Admin.Layout.{openMenu,closeMenu,skipToContent}` and `Admin.Common.{unsavedChangesTitle,unsavedChangesMessage,discard}`)
- `artifacts/store/src/components/admin/ConfirmDialog.tsx`
- `artifacts/store/src/pages/admin/AdminLayout.tsx`
- `artifacts/api-server/src/routes/admin/bundles.ts`
- Admin pages: `BannersPage.tsx`, `SettingsPage.tsx`, `PageEditorPage.tsx`, `CommentsPage.tsx`, `AuditPage.tsx`, `BundlesPage.tsx`, `ProductsPage.tsx`, `ProductFormPage.tsx`, `CategoriesPage.tsx`, `BrandsPage.tsx`, `CouponsPage.tsx`, `ReservationsPage.tsx`, `OrderDetailPage.tsx`, `ReceiptsPage.tsx`, `ReceiptDetailPage.tsx`, `SuppliersPage.tsx`, `StocktakesPage.tsx`, `StocktakeCountPage.tsx`

## Blocked / Assumptions / Not Verified
- `pnpm test:integration` (`api-integration`) was not run (requires Supabase credentials and API server on `:5000`; runs in CI).
- Playwright E2E / `@axe-core` browser scans were not run offline.
- `pnpm test:unit` with default Vitest worker concurrency timed out at 5000ms on unrelated heavy imports on Windows (`collect 1165s`). Re-running with `--maxWorkers=2 --testTimeout=30000` passed 139/142 files (1085 passed); after fixing the 3 remaining failures (`ConfirmDialog` `DialogFooter` mock compatibility, `BannersPage` inline `<dialog>`, and `ord-deposit-modal` timing), all 4 affected test files (`round-d-a11y-ux.test.ts`, `cnt-006-banner-form-focus.test.ts`, `ord-deposit-modal.test.ts`, `ord-wave2b-medium.test.ts`) passed 16/16 tests.

## Tests Added, Changed, or Deleted
- **Added** (`artifacts/store/src/__tests__/round-d-a11y-ux.test.ts`):
  - `ConfirmDialog exposes dialog semantics and closes on Escape (CNT-018)`
  - `useUnsavedChanges registers beforeunload and confirms discard only when dirty (CNT-019, CAT-029)`
  - `StocktakeTypoModal exposes dialog role and labelled quantity input (STK-020)`
  - `ImageGrid supports keyboard move-right reordering (CAT-022)`
  - `BundlesPage shows error+retry on failed load and reactivates inactive bundles (CAT-018)`
- **Changed**: None.
- **Deleted or weakened**: None.

## Migrations Added
None.

## Real Command Output

### `pnpm run typecheck` and `pnpm run audit:invariants` (after final code edit)
```
> workspace@0.0.0 typecheck C:\Users\user\Documents\ecom-wt-d
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck

artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done

> workspace@0.0.0 audit:invariants C:\Users\user\Documents\ecom-wt-d
> node scripts/audit/check-invariants.mjs

All invariant checks passed. (32 checks ok, 0 total, 0 new)
```

### Targeted Vitest run (after final code edit)
```
pnpm exec vitest run --project store-unit artifacts/store/src/__tests__/cnt-006-banner-form-focus.test.ts artifacts/store/src/__tests__/ord-wave2b-medium.test.ts artifacts/store/src/__tests__/ord-deposit-modal.test.ts artifacts/store/src/__tests__/round-d-a11y-ux.test.ts --testTimeout=30000

 ✓  store-unit  src/__tests__/round-d-a11y-ux.test.ts (5 tests) 960ms
 ✓  store-unit  src/__tests__/cnt-006-banner-form-focus.test.ts (2 tests) 1300ms
 ✓  store-unit  src/__tests__/ord-deposit-modal.test.ts (4 tests) 2134ms
 ✓  store-unit  src/__tests__/ord-wave2b-medium.test.ts (5 tests) 1678ms

 Test Files  4 passed (4)
      Tests  16 passed (16)
```
