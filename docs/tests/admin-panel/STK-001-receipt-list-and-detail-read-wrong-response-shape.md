# STK-001: Receipt list and receipt detail read a response shape the API never returns, so both pages are always empty

Status: fixed
Severity: critical
Type: bug
Area: Goods receipts (ReceiptsPage, ReceiptDetailPage, ReceiptLinesTable, ReceiptCostSummary)
Files: artifacts/store/src/pages/admin/ReceiptsPage.tsx:37, artifacts/store/src/pages/admin/ReceiptsPage.tsx:115, artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:28, artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:150, artifacts/store/src/pages/admin/ReceiptDetailPage.tsx:156, artifacts/store/src/components/admin/ReceiptLinesTable.tsx:58, artifacts/store/src/components/admin/ReceiptCostSummary.tsx:13, artifacts/api-server/src/routes/admin/receipts.ts:97, artifacts/api-server/src/routes/admin/receipts.ts:199

## Problem
`GET /admin/receipts` returns a bare JSON array and `GET /admin/receipts/:id` returns the receipt object itself, but the UI
reads `data.receipts` and `data.receipt`. The list therefore always shows "No receipts found" and every detail page shows
the same empty message, so posting and reversing receipts is unreachable from the admin panel. Even after the envelope is
fixed, the field names the components read (`suppliers.name`, `notes`, nested `product_variant`, an object of additional
costs) do not match what the API sends (`supplier_name`, `note`, flat `sku`/`product_title`, a number).

## Evidence
- API list: `return res.json(results);` (receipts.ts:97) where `results` is an array; UI: `setReceipts(data.receipts ?? []);` (ReceiptsPage.tsx:37).
- API detail: `return res.json({ id: receipt.id, ..., lines, ... })` (receipts.ts:199-214); UI: `setReceipt(data.receipt); setLines(data.receipt?.lines ?? []);` (ReceiptDetailPage.tsx:28-29) → `receipt` is `undefined` → `if (!receipt) return ... t("Admin.Receipts.empty")` (ReceiptDetailPage.tsx:99-101).
- Supplier column: UI `r.suppliers?.name` (ReceiptsPage.tsx:115, ReceiptDetailPage.tsx:150); API sends `supplier_name` (receipts.ts:84, 203).
- Notes: UI `receipt.notes` (ReceiptDetailPage.tsx:156); API sends `note` (receipts.ts:206).
- Lines: UI reads `line.product_variant?.product?.title ?? "Product Variant"` and `pv?.sku ?? line.variant_id.slice(0, 8)` (ReceiptLinesTable.tsx:58-60); API lines carry flat `sku` and `product_title` (receipts.ts:190-191), so every line would show "Product Variant" and a UUID prefix.
- Additional costs: `ReceiptCostSummary` treats `additionalCosts` as `Record<string, number>` and uses `Object.values/keys/entries` (ReceiptCostSummary.tsx:13, 31, 36); API sends `additional_costs: addlCosts` as a number (receipts.ts:210), so `Object.values(5)` is `[]` and additional costs are never shown or added to the total.

## Impact
The shop owner cannot see, open, post or reverse any goods receipt from the admin panel; inbound stock cannot be booked
through the UI at all. Once the envelope is fixed, product names, suppliers, notes and landed costs would still display wrong.

## Fix
In `ReceiptsPage.fetchReceipts` use the array directly; in `ReceiptDetailPage.fetchReceipt` use the response object directly.
Align the client types with the API: `supplier_name`, `note`, flat `sku`/`product_title` on `ReceiptLineItem`, and
`additional_costs: number` in `ReceiptCostSummary` (or change the API once and regenerate the client — the API is the source).
Prefer generated types from `@workspace/api-client-react` so this drift becomes a type error.

## Acceptance
- With one draft receipt in the database, `/admin/receipts` lists it with its supplier name.
- `/admin/receipts/:id` renders the header, the note, each line's product title and SKU, and a total that includes `additional_costs`.
- A unit test (e.g. `receipts-page.contract.test.ts`) renders both pages against a mocked API response in the real shape.


## Resolution
- **What changed:** Updated `ReceiptsPage` to read the bare array from `GET /admin/receipts` and display `supplier_name`; updated `ReceiptDetailPage` to read the bare receipt detail object directly (`supplier_name`, `note`, `reference_note`, `additional_costs`); aligned `ReceiptLinesTable` with flat `product_title`, `sku`, and `unit_of_measure` (added to `GET /admin/receipts/:id`); updated `ReceiptCostSummary` to treat `additionalCosts` as a numeric value included in the grand total.
- **Commits:** `a71580d`, `4ae9318`, `0d6ae55`
- **Tests:** `artifacts/store/src/__tests__/stk-receipts-ui.contract.test.ts` (`STK-001: ReceiptsPage renders bare array response with supplier_name`, `STK-001 & STK-006: ReceiptDetailPage renders bare detail object...`)
