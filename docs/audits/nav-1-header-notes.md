# NAV-1 module header: builder notes

Branch `nav1/module-header`, on top of 43ad802b (merged, not fast-forward).

## Changes
- `admin-layout/module-chrome.ts` (new): context `{ownsTitle, actionsSlot, subtitleSlot}` and `headerRoute(location, role)`.
- `ModuleHeader.tsx`, `ModuleTabs.tsx` (new): h1 + slots + action on a tab's own route; tab row only on deeper routes.
- `components/ui/chip-links.tsx` (new): scrolling chip row, active chip scrolled into view.
- `AdminPageHeader.tsx`: when `ownsTitle`, portals actions/subtitle into slots, no h1/back/badge.
- `AdminLayout.tsx`: owns slot state + provider, renders ModuleHeader before PlanBanner.
- `OrdersPage.tsx`: own "new order" link removed; status row now `ChipLinks`.
- `ProductsPage.tsx`: "new product" link removed. `SettingsShell.tsx`: /admin/plan link removed.
- Tests: `src/__tests__/module-header.test.ts`, `tests/e2e/admin-module-header.spec.ts`; `admin-panel.spec.ts`
  headings Coupons/Categories/Audit Log/Comments now expect the module label (Customers/Products/Settings/Customers).

## Blocked
None. No missing strings.

## Assumptions
- Unit test is `.test.ts` (not `.tsx`): vitest `include` only matches `src/**/*.test.ts`.
- Orders chip row is shown at all widths (replaces the underline row).
- E2E sidebar check assumes the sidebar nav (aria-label "Shop admin") links carry aria-current (other agent's work).

## Not verified
Playwright E2E (written, not run); integration tier; visual check in a browser.

## Commands
- typecheck: all packages Done, no errors.
- `vitest run module-header.test.ts`: 3 passed.
- `audit:invariants`: "All invariant checks passed."
- `pnpm test:unit` (first full run): 2467 passed, 1 failed (shl-010-016 SHL-016: adminJson mock returned undefined for the new inbox call). Fixed by an empty adminJson answer in that test; the two files re-ran green (5 passed). Full run not repeated (about 30 min).
