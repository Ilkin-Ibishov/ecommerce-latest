# SHL-011: Shared `DataTable` renders no loading or error state and mislabels every header as sortable

Status: fixed
Severity: medium
Type: ux
Area: `components/admin/DataTable.tsx` (Orders, Users, Audit, Brands)
Files: artifacts/store/src/components/admin/DataTable.tsx:12-19, artifacts/store/src/components/admin/DataTable.tsx:28-53, artifacts/store/src/components/admin/DataTable.tsx:44

## Problem
`DataTable` takes `loading` but only uses it to suppress the empty row. On first load the body is
blank; on page/search change the previous page's rows stay visible with no indication; it has no
`error` prop. Every `<th>` gets `aria-sort="none"`, and sortable headers (`SortableHeader`) cannot
be used inside it.

## Evidence
- `DataTable.tsx:28` — `const showEmpty = !loading && rows.length === 0;`
- `:52-69` — when `loading` is true the table renders `rows` (initially `[]` → empty `<tbody>`);
  no skeleton, spinner, `aria-busy`, or dimming.
- `DataTableProps` (`:12-19`) has no `error`/`onRetry`; `useAdminList` returns `error`
  (`useAdminList.ts:39`) that therefore has nowhere to go (SHL-004).
- `:44` — `aria-sort="none"` on every header, including non-sortable ones; ARIA reserves
  `aria-sort` for sortable columns.
- `Column` (`:4-10`) has no sort config, so Products and Inventory (which sort) build their own
  tables with `SortableHeader` instead of the shared component.

## Impact
Owners click "Next" and see the old page for a moment with no feedback, or a blank table on slow
connections; screen-reader users are told every column is sortable.

## Fix
Add `aria-busy={loading}` on the table and a skeleton/"Loading…" row when `loading && rows.length === 0`
(dim rows otherwise); add `error?: ReactNode` rendered as a full-width row with retry; add an
optional `sort` on `Column` that renders `SortableHeader` with a real `aria-sort`; drop the
blanket `aria-sort="none"`.

## Acceptance
- First load of `/admin/orders` shows a loading row, then data.
- A failing fetcher shows the error row with a Retry button.
- No `aria-sort` attribute on non-sortable headers.

## Resolution
Verified `artifacts/store/src/components/admin/DataTable.tsx`:
- Renders `aria-busy={loading}` on `<table>`, a loading row when `loading && rows.length === 0`, and dims prior rows (`opacity-60`) while reloading.
- Renders a `role="alert"` error row with optional message and `onRetry` button when `error` is present.
- Renders `aria-description="Sortable"` and the interactive sort `<button>` strictly when `col.sortable && onSort`, and sets `aria-sort` only on the active sorted column header (omitting it on non-sortable headers).
- Covered by `artifacts/store/src/__tests__/shl-wave2b-medium.test.ts`.
