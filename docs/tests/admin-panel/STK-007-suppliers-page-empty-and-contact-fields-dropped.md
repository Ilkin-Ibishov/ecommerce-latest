# STK-007: Suppliers page is always empty, and supplier contact fields are sent to columns that do not exist

Status: fixed
Severity: high
Type: bug
Area: Suppliers (SuppliersPage, SupplierModal)
Files: artifacts/store/src/pages/admin/SuppliersPage.tsx:21, artifacts/store/src/pages/admin/SuppliersPage.tsx:49, artifacts/store/src/pages/admin/SuppliersPage.tsx:122, artifacts/store/src/components/admin/SupplierModal.tsx:8, artifacts/store/src/components/admin/SupplierModal.tsx:62, artifacts/api-server/src/routes/admin/suppliers.ts:41, artifacts/api-server/src/routes/admin/suppliers.ts:62, supabase/migrations/20261130061537_remote_schema.sql:754

## Problem
`GET /admin/suppliers` returns a bare array; the page reads `data.suppliers`, so the table always says "No suppliers
found" and suppliers cannot be edited or deleted. The modal collects contact person, phone, email and address and sends
them as `contact_name`, `phone`, `email`, `address`; the API reads only `name, contact_info, notes, is_active`, and the
table has exactly those columns. Everything except the name is silently discarded. The modal also keeps a `notes` state
but renders no notes input.

## Evidence
- `setSuppliers(data.suppliers ?? []);` (SuppliersPage.tsx:21) vs `return res.json(data ?? []);` (suppliers.ts:41).
- Client type and payload: `contact_name`, `phone`, `email`, `address`, `notes` (SupplierModal.tsx:8-16, 61-67).
- API: `const { name, contact_info, notes, is_active } = req.body;` (suppliers.ts:62 for POST, 90 for PATCH).
- Table: `suppliers (id, name, contact_info, notes, is_active, created_at, updated_at)` (remote_schema.sql:754-763).
- Page columns and search read `s.contact_name`, `s.phone`, `s.email` (SuppliersPage.tsx:49-50, 122-124) — always empty; `contact_info` (what the reorder page shows as the supplier contact) is never displayed or editable.
- `notes` has state (SupplierModal.tsx:32) but no `<textarea>` in the form (lines 96-146).

## Impact
The owner cannot see or manage suppliers, and every phone number or contact typed in is lost without an error. Reorder
suggestions grouped by supplier show no contact because `contact_info` is never filled.

## Fix
Read the array directly in `SuppliersPage`. Make the modal match the schema: one `contact_info` field (phone/contact) and a
`notes` textarea; drop `contact_name/phone/email/address` from `SupplierItem`, the table and search (or add columns in a
migration first if the owner wants them separately — do not send fields the API ignores). Use generated client types.

## Acceptance
- `/admin/suppliers` lists existing suppliers; editing one shows its stored contact info and notes.
- Saving a supplier persists `contact_info` and `notes`; a reload shows them.
- Search matches on name and contact info.


## Resolution
- **What changed:** Updated `SuppliersPage` to read the bare array from `GET /admin/suppliers`, display and filter by `name`, `contact_info`, and `notes`, and confirm deletes via `useConfirm()` + `<ConfirmDialog />`. Updated `SupplierModal` (migrated to native `<dialog>`) to edit and submit only the real schema fields (`name`, `contact_info`, `notes`, `is_active`) and removed the ignored `contact_name`/`phone`/`email`/`address` fields.
- **Commits:** `a71580d`, `7e46513`, `0d6ae55`
- **Tests:** `artifacts/store/src/__tests__/stk-suppliers-stocktakes-ui.contract.test.ts` (`STK-007: SuppliersPage reads bare array, displays contact_info & notes, and filters by contact_info`, `STK-007: SupplierModal submits only schema fields (name, contact_info, notes, is_active)`)
