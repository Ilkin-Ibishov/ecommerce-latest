# CAT-013: Staff see an editable stock cell on Inventory, but every save fails with "Forbidden"

Status: fixed
Severity: medium
Type: ux
Area: Admin > Inventory
Files: artifacts/store/src/pages/admin/InventoryPage.tsx:576, artifacts/store/src/pages/admin/AdminLayout.tsx:32, artifacts/api-server/src/routes/admin/products.ts:226, artifacts/store/src/components/admin/StockCell.tsx:6, artifacts/store/src/pages/admin/InventoryPage.tsx:564

## Problem
`/admin/inventory` is a staff-allowed page. Every row renders `StockCell` regardless of role, and the cell calls `PATCH /admin/products/:id/stock`, which is `requireAdmin`. A staff user can open the editor, pick a reason (including the admin-only "Stocktake Correction"), and press save, and gets "Forbidden". The product title on each row also links to `/admin/products/:id/edit`, a page staff are not allowed to open.

## Evidence
- `AdminLayout.tsx:31-32`: `isStaffAllowedAdminPath` returns true for `"/admin/inventory"`.
- `InventoryPage.tsx:576`: `<StockCell ...>` is not wrapped in `isAdmin`, whereas the value column and the CSV value are gated (`:303-305`, `:342`).
- `products.ts:226`: `router.patch("/admin/products/:id/stock", requireAdmin, ...)`.
- `StockCell.tsx:6-13`: the reason list contains `stocktake_correction`, which the ledger route reserves for admins (`inventory.ts:419`).
- `InventoryPage.tsx:564-569`: the product title is a `Link` to `/admin/products/${p.id}/edit` for every role.

## Impact
Cashier and stock staff hit an editor that cannot work, see an unexplained "Forbidden", and are sent to pages they cannot open.

## Fix
Render `StockCell` only when `isAdmin`, and show the plain number otherwise. Alternatively, route staff edits through `POST /admin/stock/adjust` (staff-allowed) with only staff-permitted reasons. Render the title as plain text for staff.

## Acceptance
- As staff, the Inventory stock column is read-only and the title is not a link to the product editor.
- As admin, the stock cell still edits and saves.

## Resolution
- `StockCell.tsx`: added `readOnly?: boolean` prop that renders non-interactive plain text (without edit button or product-edit link) when true.
- `InventoryPage.tsx`: gated the product title `<Link>` to `/admin/products/:id/edit` behind `isAdmin` (rendering plain text for staff) and passed `readOnly={!isAdmin}` to `<StockCell />`.
