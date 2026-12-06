# ORD-010: Counter receipts print net line totals and then subtract the discount again

Status: fixed
Severity: medium
Type: business
Area: Counter / receipts
Files: artifacts/store/src/components/admin/counter/ReceiptModal.tsx:77, artifacts/store/src/components/admin/counter/ReceiptModal.tsx:137-156, artifacts/store/src/pages/admin/CounterReceiptPage.tsx:39, artifacts/store/src/pages/admin/CounterReceiptPage.tsx:51-59, lib/counter-pricing/src/index.ts:92-102

## Problem
`net_line_total` is the line amount after bundle and owner discounts are allocated to it. Both receipt views print each line's `net_line_total`, then a "Discount −(bundle_discount + owner_discount)" row, then the total. The printed lines already add up to the total, so the receipt shows the discount taken twice and its arithmetic does not add up. Each line also shows `qty × charged_unit_price` next to a different, already-discounted amount.

## Evidence
- `counter-pricing/src/index.ts:95-102` — `net = net1 - ownerShares`, `net1 = gross - bundle shares`; `total_amount = sum(net)`.
- `ReceiptModal.tsx:142` prints `l.net_line_total`; `:77` `discount = bundle_discount + owner_discount`; `:147-152` prints `−{discount}`; `:153-156` prints `total_amount`.
- `CounterReceiptPage.tsx:54` prints `net_line_total`; `:39` same discount sum; `:58-59` discount row and total.

## Impact
Customer receipts look wrong (sum of lines − discount ≠ total), inviting disputes; an accountant cannot reconcile a paper receipt.

## Fix
Print the gross line amount (`quantity × charged_unit_price`) on each line, then the discount row, then the total — or keep net lines and drop the discount row. Apply the same change in both `ReceiptModal.tsx` and `CounterReceiptPage.tsx` (ideally one shared receipt body component).

## Acceptance
- For a sale with a bundle discount, printed lines − discount = printed total (component test on the receipt body).

## Resolution
- Extracted shared `ReceiptBody` component (`artifacts/store/src/components/admin/counter/ReceiptBody.tsx`) with `grossLineTotal(quantity, chargedUnitPrice)` using whole-qəpik arithmetic.
- Updated both `ReceiptModal.tsx` and `CounterReceiptPage.tsx` to render `ReceiptBody` so each line displays its gross amount (`quantity × charged_unit_price`) before the discount row and total.
- Verified with unit test in `artifacts/store/src/__tests__/ord-wave2b-medium.test.ts`.
