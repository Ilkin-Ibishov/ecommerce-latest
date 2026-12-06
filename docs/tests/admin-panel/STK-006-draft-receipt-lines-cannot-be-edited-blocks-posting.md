# STK-006: Draft receipts cannot be edited in the UI — staff-entered lines without cost can never be posted, and drafts cannot be discarded

Status: fixed
Severity: high
Type: ux
Area: Goods receipts and stocktakes (ReceiptDetailPage, ReceiptLinesTable, StocktakesPage)
Files: artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:41, artifacts/store/src/components/admin/ReceiptLinesTable.tsx:64, artifacts/api-server/src/routes/admin/receipt-lines.ts:57, artifacts/api-server/src/routes/admin/receipt-lines.ts:68, artifacts/api-server/src/routes/admin/receipts.ts:218, artifacts/api-server/src/routes/admin/receipts.ts:248, artifacts/api-server/src/routes/admin/stocktakes.ts:143, supabase/migrations/20261130061537_remote_schema.sql:2012

## Problem
The API supports editing a draft line (quantity, unit cost), editing the receipt header, and discarding a draft receipt or
stocktake, but the UI offers none of it: lines can only be added or deleted. Staff receive goods (the receiving workflow is
staff-or-admin) but cannot send a cost; posting requires every line to have a cost. The owner's only way to post such a
receipt is to delete and re-scan every line.

## Evidence
- Staff lines carry no cost: cost row is inserted only `if (userRole === "admin" && typeof unit_cost === "number" ...)` (receipt-lines.ts:57).
- Posting refuses: `RAISE EXCEPTION 'Cannot post receipt %: every line must carry a non-negative unit cost'` (remote_schema.sql:2007-2014).
- Existing API not used by the UI: `PATCH /admin/receipts/:id/lines/:lineId` (receipt-lines.ts:68), `PATCH /admin/receipts/:id` (receipts.ts:218), `DELETE /admin/receipts/:id` (receipts.ts:248), `DELETE /admin/stocktakes/:id` (stocktakes.ts:143). The only line mutations in `ReceiptDetailPage` are POST and DELETE (ReceiptDetailPage.tsx:41-64); `ReceiptLinesTable` renders read-only cells and a delete button (ReceiptLinesTable.tsx:64-92). No component calls `DELETE /admin/stocktakes/:id`.
- An admin line scanned without a cost (`const cost = isAdmin && unitCost ? parseFloat(unitCost) : undefined`, ReceiptScannerBar.tsx:51) has the same problem.

## Impact
The documented staff-receives / owner-costs-and-posts workflow cannot be completed. Mistyped quantities, supplier or posting
date cannot be corrected, abandoned drafts pile up in the list forever (receipts and stocktakes alike).

## Fix
In `ReceiptLinesTable`, make quantity editable for drafts and unit cost editable for admins on drafts, saving through
`PATCH /admin/receipts/:id/lines/:lineId`. Add an edit-header form and a "Discard draft" action (with `useConfirm()`) on
`ReceiptDetailPage`, and a "Discard draft" action for draft stocktakes for the owner. Highlight lines missing a cost and
disable "Post" with a message while any line lacks one.

## Acceptance
- An owner can open a staff-entered draft, fill each line's unit cost inline, and post it.
- Quantity, supplier, posting date and note of a draft receipt can be corrected in the UI.
- Draft receipts and draft stocktakes can be discarded after a confirmation dialog.


## Resolution
- **What changed:** Added inline quantity (staff/admin) and unit cost (admin) editing to `ReceiptLinesTable` backed by `PATCH /admin/receipts/:id/lines/:lineId`, highlighted lines missing a unit cost with a banner and disabled Post until all lines carry a cost, added an inline draft header editor (`PATCH /admin/receipts/:id`) and `useConfirm()`-backed Discard Draft action (`DELETE /admin/receipts/:id`) on `ReceiptDetailPage`, and added owner-only Discard Draft actions (`DELETE /admin/stocktakes/:id` with `useConfirm()`) on `StocktakesPage` and `StocktakeVariancePage`.
- **Commits:** `4ae9318`, `09b50d1`, `0d6ae55`
- **Tests:** `artifacts/store/src/__tests__/stk-receipts-ui.contract.test.ts` (`STK-001 & STK-006`), `artifacts/store/src/__tests__/stk-suppliers-stocktakes-ui.contract.test.ts` (`STK-006: StocktakesPage allows owner to discard a draft stocktake after confirmation`)
