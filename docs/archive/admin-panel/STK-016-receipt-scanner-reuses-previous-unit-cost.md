# STK-016: Receipt scanner keeps the last unit cost and quantity, so the next scanned product is booked at the previous product's cost

Status: fixed
Severity: medium
Type: business
Area: Goods receipts (ReceiptScannerBar)
Files: artifacts/store/src/components/admin/ReceiptScannerBar.tsx:47, artifacts/store/src/components/admin/ReceiptScannerBar.tsx:51, artifacts/store/src/components/admin/ReceiptScannerBar.tsx:54, artifacts/store/src/components/admin/ReceiptScannerBar.tsx:122

## Problem
After a line is added, the scanner clears only the barcode. The unit cost and quantity inputs keep their values, and the
barcode input gets focus again, so the natural scan-scan-scan flow books every following product with the first product's
cost and quantity. Nothing on the line shows that the cost was carried over. Choosing from the multi-match picker also
runs without the loading guard, so a double click adds the line twice.

## Evidence
- `const cost = isAdmin && unitCost ? parseFloat(unitCost) : undefined;` then `await onAddLine(...)`, followed by `setBarcode(""); setCandidates(null); inputRef.current?.focus();` (ReceiptScannerBar.tsx:47-57) — `unitCost` and `quantity` are never reset.
- Picker path: `onSelect={addMatchedVariant}` (line 122) does not set `loading`, unlike the form submit path (lines 29-43).
- Cost is the input of weighted-average cost on posting: `v_unit_cost := COALESCE(v_m.receipt_cost, 0)` (supabase/migrations/20261130070200_restore_variant_cost_basis_guards.sql:100).

## Impact
Wrong purchase costs flow into the variant's average cost, COGS and margins once the receipt is posted; quantities are
silently multiplied when a pack-size product follows one scanned with a larger quantity.

## Fix
In `addMatchedVariant`, reset `quantity` to "1" and `unitCost` to "" after a successful add (or show the last-used cost as
a placeholder the user must confirm). Set `loading` around the picker path too.

## Acceptance
- After adding a line, the quantity input shows 1 and the unit-cost input is empty.
- Double-clicking a candidate in the picker adds one line.

## Resolution
- Updated `addMatchedVariant` in `artifacts/store/src/components/admin/ReceiptScannerBar.tsx` to reset `quantity` to `"1"` and `unitCost` to `""` after each successful add, and added a `submittingRef` + `loading` guard around both scan submit and picker selection.
- Verified with unit tests in `artifacts/store/src/__tests__/stk-wave2c-medium.test.ts`.
