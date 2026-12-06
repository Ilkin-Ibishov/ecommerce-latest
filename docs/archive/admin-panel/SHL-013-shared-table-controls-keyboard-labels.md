# SHL-013: Sort headers are mouse-only and the shared search box has no accessible name

Status: fixed
Severity: medium
Type: a11y
Area: `SortableHeader`, `SearchInput` (Products, Inventory, Orders, Users)
Files: artifacts/store/src/components/admin/SortableHeader.tsx:17-31, artifacts/store/src/components/admin/SearchInput.tsx:11-41

## Problem
`SortableHeader` puts `onClick` on a `<th>` — not focusable, no key handler, no `aria-sort`, so
sorting is impossible from the keyboard and the current sort is invisible to screen readers.
`SearchInput` has no label, an unlabeled icon-only clear button and an English default placeholder.
(Pagination's English aria-labels are filed as CNT-017.)

## Evidence
- `SortableHeader.tsx:18-21` — `<th … onClick={() => onSort(sortKey, nextDir)}>`; no `<button>`,
  `tabIndex`, `onKeyDown`, or `aria-sort`. Used for every sortable column in Products
  (`ProductsPage.tsx:296-302`) and Inventory.
- `SearchInput.tsx:29-34` — `<input type="text" placeholder=…>` with no `aria-label`/`<label>`;
  the placeholder is the only name and disappears once text is typed.
- `:37-39` — clear `<button>` contains only an `X` icon: no accessible name, no `type="button"`.
- `:11` — default `placeholder = "Search..."` (English) although `Admin.Common.search` exists.
- `:18-22` — the debounce effect calls `onChange` from a stale closure (deps omit `onChange` and
  `value`); harmless today only because callers pass stable setters.

## Impact
Keyboard and screen-reader users cannot sort product/inventory tables and cannot identify the
search field or its clear button.

## Fix
Render a `<button type="button">` inside the `<th>` and put `aria-sort="ascending|descending"` on
the active `<th>`. Give `SearchInput` an `aria-label` prop (defaulting to `t("Admin.Common.search")`),
`type="search"`, and a labelled `type="button"` clear button; include `onChange` in the effect deps.

## Acceptance
- Tab reaches each sortable header; Enter toggles sort; the active header exposes `aria-sort`.
- The search input and clear button have accessible names in the current admin locale.

## Resolution
- Already fixed prior to Round D in commit `8543e49` (`fix(shl): fix Pagination clamping and table/search a11y controls (SHL-001, SHL-004)`): `SortableHeader.tsx` renders `<button type="button">` inside `<th scope="col" aria-sort=...>`, and `SearchInput.tsx` uses `t("Admin.Common.search")` as default placeholder/`aria-label`, `role="searchbox"`, `type="button"` + `aria-label={t("Admin.Counter.clearSearch")}` on clear, and `onChangeRef` to avoid stale closures.
- Verified in `artifacts/store/src/__tests__/admin-table-controls.test.ts`.
