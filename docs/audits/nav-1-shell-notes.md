# NAV-1 shell builder notes (branch nav1/shell)

## Changed
- `nav.ts`: only `isStaffAllowedAdminPath` is left (old items, groups, helpers removed).
- `nav-actions.ts`: `mobileTabs(role)` reads the module map (adds `moduleKey`); new `mobileTabKeys(role)`. Seller Money keeps `Admin.Shell.tabCash`. Returns `MobileTab[]` (was a 3-tuple).
- `SidebarNav.tsx`: flat module list, Settings pinned below a gap, red pill from `useNeedsYouCounts`; phone sheet rows (tab subtitle, chevron, 48 px) skip modules on the bottom bar. `AdminSidebar.tsx`: stops using `inboxCount` (prop kept for AdminLayout).
- `AdminTopBar.tsx`: module > tab breadcrumb (tab hidden when equal to module); bell on every width.
- `AdminBottomNav.tsx`: active tab = module key from `activeRoute`.
- `CommandPalette.tsx` + new `palette-entries.ts` (`paletteEntries(role, t)`, pure, de-duplicated by href).
- Tests: `admin-shell-nav.test.ts` rewritten on modules.ts (+ palette), s9 assertion moved to `MODULES`, `staff-access.spec.ts` (bell, sidebar scoped by "Shop admin"), new `admin-modules-nav.spec.ts`.

## Blocked
None.

## Assumptions
- The sidebar is the nav named "Shop admin" (`Admin.Layout.adminPanel`); the phone sheet is the dialog with the same name.
- `search-and-navigation.spec.ts` only covers the storefront header, so it is untouched.
- Subtitle is shown only for modules with 2+ tabs.

## Not verified
- Playwright E2E (needs a server and Supabase): written, not run.
- No visual check in a browser (sidebar gap, sheet row layout).

## Output tails
- `pnpm run typecheck`: `artifacts/store typecheck: Done`, exit 0.
- `pnpm run audit:invariants`: `All invariant checks passed.`
- `pnpm test:unit`: see below.
