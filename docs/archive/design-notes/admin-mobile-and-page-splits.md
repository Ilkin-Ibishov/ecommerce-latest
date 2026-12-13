# Admin mobile tables (MB-02, MB-03) and page splits

Spec: QA report `storefront-qa-2026-12-06` (MB-02, MB-03, SF-12) plus the deferred 500+ line admin pages. Owner approval delegated.

## MB-02 / MB-03
Below 768px an admin table renders each row as a card. CSS only (`.admin-cards` in `index.css`): `thead` is visually hidden, `td[data-label]` shows its column label before the value. `DataTable` fills `data-label` from `Column.label` or a string `header`. `ProductsPage` and `InventoryPage` have hand-written tables and get `data-label` per cell. Row buttons and selects in cards get a 40px minimum height; `ProductsPage` icon buttons use `p-3` below `md`.
Trade-off: sort headers are hidden on phones (still in the accessibility tree). Sorting on a phone was not reachable before either, since the header scrolled off-screen.
Skipped: Settings/other hand-written tables (not in the QA list).

## SF-12
Already on main: `IdentityContactTab` shows `storeNameFallbackHint` when EN or RU is empty. No change.

## Page splits (behavior-preserving)
Extract sub-components and hooks into a sibling folder per page (`pages/admin/<page>/`), keeping the default export in place. No logic changes, no new strings, every new file ≤200 lines. Pages: InventoryPage, PageEditorPage, ProductFormPage, ReceiptDetailPage, BrandsPage, StocktakeVariancePage, OrderDetailPage, DashboardPage, AdminLayout.
Check: typecheck, `test:unit`, `audit:invariants`. Not verified in a browser unless the local run works (see PR).
