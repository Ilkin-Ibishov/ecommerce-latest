# NAV-1 test plan (G1)

Spec: `docs/tasks/nav-1-admin-modules.md`. Design: `docs/design-notes/nav-1-admin-modules.md`.
Tests are committed red before the screens change (G2). Unit tests run offline in `store-unit`; Playwright runs
in CI. No test is skipped or deleted: tests of removed functions are rewritten against the new ones.

| AC | Test | File | Red until |
|---|---|---|---|
| 1 Map complete | Every href of the pre-slice `navItems` (fixed list in the test) except `/admin` and `/admin/notifications` resolves through `activeRoute` to exactly one module; every `MODULES` tab href is a route in `App.tsx` (fixed list). | `src/__tests__/nav-modules.test.ts` | `MODULES` exists |
| 1 Rules | Owner sees 9 modules; staff sees till, orders, products, stock, money with exactly the spec's tabs; `enabled` filter drops modules; `activeRoute` cases: `/admin/receipts`, `/admin/counter/debts`, `/admin/reports/losses`, `/admin/cash/history`, `/admin/margins`, `/admin/counter/customers/x`, `/admin/gift-boxes/x`, `/admin`, `/admin/notifications` (null). | same | same |
| 2 Owner menu | 1280 px owner: sidebar links in order Bu gün … Vitrin, then Parametrlər after the gap; no Bildirişlər. | `tests/e2e/admin-modules.spec.ts` | sidebar change |
| 3 Active | `/admin/receipts`, `/admin/counter/debts`, `/admin/gift-boxes/:id`: module link and tab link both `aria-current="page"` (tab row found by its nav label, not the Orders status row). | same | module header |
| 4 Seller | Seller sidebar: Kassa, Sifarişlər, Məhsullar, Anbar, Pul only; Anbar tabs without Nə sifariş etməli; Pul tabs without Xülasə, Hesabatlar; `/admin/users` and `/admin/reports` show the owner-only panel. | `tests/e2e/staff-access.spec.ts` (updated) | sidebar change |
| 5 Bell | Desktop and 390 px: no Bildirişlər in the sidebar or sheet; bell visible with the count; click opens `/admin/notifications`. | `tests/e2e/admin-modules.spec.ts`; the Bildirişlər step in `staff-access.spec.ts` moves to the bell | bell on desktop |
| 6 Today | Owner `/admin`: three tiles (today vs yesterday), the queue, the reports link; no chart, table, breakdown or period picker. Unit: tile numbers from two mocked `/admin/money/summary` answers (%, "N kassada · N onlayn", zero-yesterday case shows no %). | e2e same file; `src/__tests__/today-tiles.test.tsx` | Today change |
| 7 Reports | `/admin/reports`: picker and every moved block; unit: the page renders the same `useDashboardData` values as the old Today for one mocked period. Seller: owner-only panel. | same files | route exists |
| 8 Phone | 390 px: bottom bar tabs as before per role; "Daha çox" rows with tab-name subtitles, Parametrlər last; a module page shows chips, active chip within the viewport, chip height ≥ 40 px. | `tests/e2e/admin-modules.spec.ts` | phone change |
| 9 Search | Unit: palette entries contain every visible tab label plus Bildirişlər (and Kassa tarixçəsi, Qazanc hesabatı for the owner). E2E: Ctrl K, type "Sayım", Enter opens `/admin/stocktakes`. | `src/__tests__/nav-modules.test.ts`; e2e | palette change |
| 10 Nothing lost | Route list in `App.tsx` unchanged plus `/admin/reports` (unit, fixed list); browser back after a tab click returns to the previous tab; locale key parity for new keys (existing schema check). | unit + e2e | — |

Existing tests to update, not delete: `src/__tests__/admin-shell-nav.test.ts` (uses `navItems`,
`groupNavItems`, `activeNavHref`), `src/__tests__/s9-order-desk-ui.test.ts` line 167 (`navItems` orders entry),
`tests/e2e/staff-access.spec.ts` (sidebar labels, Bildirişlər link).

Not verifiable here: visual match with canvas boards 71, 10, M1, M11, M27 (owner checks at the G4 demo).
