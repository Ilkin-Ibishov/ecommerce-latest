# STK-012: Deleting a supplier hard-deletes it and blanks the supplier on every posted receipt

Status: fixed
Severity: medium
Type: business
Area: Suppliers (SuppliersPage, suppliers API)
Files: artifacts/store/src/pages/admin/SuppliersPage.tsx:33, artifacts/store/src/pages/admin/SuppliersPage.tsx:141, artifacts/api-server/src/routes/admin/suppliers.ts:230, artifacts/api-server/src/routes/admin/suppliers.ts:235, supabase/migrations/20261130061537_remote_schema.sql:3517

## Problem
`DELETE /admin/suppliers/:id` removes the row. The foreign key from `goods_receipts.supplier_id` is `ON DELETE SET NULL`,
so every past receipt — including posted ones that are part of the cost history — loses its supplier. Suppliers already
have an `is_active` flag that the receipt modal filters on, which is the safe way to retire one. The page also shows the
delete button to staff although the route is owner-only.

## Evidence
- `await (admin as any).from("suppliers").delete().eq("id", id);` (suppliers.ts:235) behind `requireAdmin` (line 230).
- `goods_receipts_supplier_id_fkey ... REFERENCES public.suppliers(id) ON DELETE SET NULL` (remote_schema.sql:3517).
- Active filter already exists: `(res.suppliers ?? []).filter((s) => s.is_active)` (NewReceiptModal.tsx:30); the modal has an Active checkbox (SupplierModal.tsx:131).
- Delete button rendered for every role (SuppliersPage.tsx:141-147); confirmation text only asks "Are you sure ...?" without saying receipts will lose the supplier (`Admin.Suppliers.deleteConfirm`).
- Reorder suggestions pick the supplier from the latest posted receipt (`recent_suppliers` CTE, remote_schema.sql:1712-1722), so deleted suppliers also vanish from reorder grouping.

## Impact
One click permanently removes who supplied past goods: purchase history, supplier returns and reorder grouping become
unattributable. Staff click a button that always fails with "Forbidden".

## Fix
Refuse delete when the supplier is referenced by any receipt (return 409 with a message) and offer "Deactivate" instead;
or replace delete with deactivate entirely. Hide the delete action for non-owners using `useAdminRole()`.

## Acceptance
- Deleting a supplier with receipts returns 409 and leaves all receipts' `supplier_id` intact.
- A supplier with no receipts can still be deleted by the owner after confirmation.
- Staff do not see the delete action.

## Resolution
Closed 2026-12-06 in Round C. Updated `DELETE /admin/suppliers/:id` (`suppliers.ts`) to check `goods_receipts` first and return `409 supplier_in_use` when any receipt references the supplier, and updated `SuppliersPage.tsx` using `useAdminRole()` to hide the Delete button from staff users. Verified in `artifacts/store/src/__tests__/stk-012-017-018-022.test.ts`.
