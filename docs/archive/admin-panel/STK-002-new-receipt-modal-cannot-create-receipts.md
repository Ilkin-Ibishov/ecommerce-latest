# STK-002: New receipt modal cannot create a receipt, and on the API side half its fields are silently dropped

Status: fixed
Severity: critical
Type: bug
Area: Goods receipts (NewReceiptModal)
Files: artifacts/store/src/components/admin/NewReceiptModal.tsx:30, artifacts/store/src/components/admin/NewReceiptModal.tsx:34, artifacts/store/src/components/admin/NewReceiptModal.tsx:44, artifacts/store/src/components/admin/NewReceiptModal.tsx:49, artifacts/store/src/components/admin/NewReceiptModal.tsx:51, artifacts/store/src/components/admin/NewReceiptModal.tsx:58, artifacts/store/src/components/admin/NewReceiptModal.tsx:70, artifacts/api-server/src/routes/admin/receipts.ts:105, artifacts/api-server/src/routes/admin/receipts.ts:107, artifacts/api-server/src/routes/admin/receipts.ts:124, artifacts/api-server/src/routes/admin/suppliers.ts:41

## Problem
The modal loads suppliers from `res.suppliers`, but `GET /admin/suppliers` returns a bare array, so the supplier select is
always empty and the form refuses to submit ("Please select a supplier"). If that is bypassed, the create call succeeds
but the modal then reads `res.receipt.id` from a response that is the receipt itself, throws, and shows an error — the user
retries and creates duplicate drafts. The receipt number, `notes` and the shipping/customs object the modal sends are not
fields the API reads.

## Evidence
- `const active = (res.suppliers ?? []).filter(...)` (NewReceiptModal.tsx:30) vs `return res.json(data ?? []);` (suppliers.ts:41).
- `if (!supplierId) { setError("Please select a supplier"); return; }` (NewReceiptModal.tsx:44); the `<select>` is also `required` (line 94).
- `onCreated(res.receipt.id);` (NewReceiptModal.tsx:70) vs `return res.status(201).json(receipt);` (receipts.ts:129) → `TypeError` caught at line 72 → error banner after a successful insert.
- API destructures `{ supplier_id, posting_date, reference_note, note, additional_costs }` (receipts.ts:105). The modal sends `receipt_number` (line 49, generated as `GR-<last 6 ms digits>` at line 34) — ignored, the API generates its own `GR-${Date.now().toString(36)}` (receipts.ts:107), so the number shown in the form is never the stored one; `notes` (line 51) — ignored, API reads `note`; `additional_costs: { shipping, customs }` (line 58) — dropped, because the API only stores it when `typeof additional_costs === "number"` (receipts.ts:124).

## Impact
No goods receipt can be created from the admin panel. Where one is created, the owner's notes and landed costs are lost
without any message, and failed-looking submits leave orphan draft receipts.

## Fix
In `NewReceiptModal`: read the suppliers array directly, use `res.id`, send `note` (and `reference_note` for the supplier's
invoice number instead of a fake receipt number field), and send `additional_costs` as one number (sum of the two inputs)
— or remove the two inputs, since the design note `docs/archive/design-notes/m2a-receiving-cost.md` §Q2 stores a single
`additional_costs` value. Remove the client-side receipt-number field. Use generated client types.

## Acceptance
- Opening the modal lists active suppliers; submitting navigates to the new receipt with no error banner.
- The stored receipt has the entered note and the entered additional cost.
- No field in the request body is ignored by `POST /admin/receipts` (covered by a contract test).


## Resolution
- **What changed:** Updated `NewReceiptModal` (migrated to native `<dialog>`) to read active suppliers directly from the bare `GET /admin/suppliers` array, read `res.id` from `POST /admin/receipts`, replace the fake client-side receipt number with optional `reference_note`, send `note` instead of `notes`, and send a single numeric `additional_costs` value (validated with Zod in `POST /admin/receipts`).
- **Commits:** `a71580d`, `4ae9318`, `0d6ae55`
- **Tests:** `artifacts/store/src/__tests__/stk-receipts-ui.contract.test.ts` (`STK-002: NewReceiptModal loads bare suppliers array, submits exact API fields, and reads res.id`)
