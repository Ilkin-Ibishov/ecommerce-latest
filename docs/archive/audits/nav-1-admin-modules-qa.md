# NAV-1 test plan

Spec: `docs/tasks/nav-1-admin-modules.md`. Unit tests in `artifacts/store/src/__tests__/`, E2E in
`artifacts/store/tests/e2e/` (CI only).

| AC | Unit | E2E |
|---|---|---|
| 1 Map complete | `nav-modules`: old menu routes owned by one module; every tab is a route in `App.tsx` | — |
| 2 Owner menu | `nav-modules` (order) | `admin-modules-nav` |
| 3 Active | `nav-modules` (longest prefix), `module-header` | `admin-module-header` |
| 4 Seller | `nav-modules` (seller tabs), `module-header` (no owner action) | `staff-access` |
| 5 Bell | — | `admin-modules-nav`, `staff-access` |
| 6 Today | `today-tiles`, `today-sales`, `shl-010-016-ui` | `admin-today-reports` |
| 7 Reports | `dashboard-revenue`, `shl-wave2b-medium` | `admin-today-reports` |
| 8 Phone | `admin-shell-nav` (phone bar) | `admin-modules-nav`, `admin-module-header` |
| 9 Search | `admin-shell-nav` (palette) | `admin-modules-nav` |
| 10 Nothing lost | `nav-modules` (routes) | `admin-modules-nav` (back button) |

Badges: `needs-you-counts`, `module-header`. Not verifiable here: visual match with boards 71, 10, M1, M11, M27
(G4 demo).
