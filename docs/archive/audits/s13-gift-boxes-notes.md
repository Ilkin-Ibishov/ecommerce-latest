# Slice S13 gift boxes: audit and open items

## Audit (2026-12-14, read-only review of the whole slice)
| # | Finding | Result |
|---|---|---|
| 1 | Online checkout with a box and a coupon always failed: `/coupons/validate` took the full subtotal | Fixed: the cart sends `items`, the route leaves box lines out |
| 2 | A seller's till discount on a cart with a box was refused (ST137) | Fixed: the sale discount never touches box lines |
| 3 | A seller could hold a box below its price | Fixed: trigger on `reservations` (ST137), pgTAP |
| 4 | Held parts sold at the till could still become boxes at confirm | Fixed: confirm checks parts on hand (ST133), pgTAP |
| 5 | The batch screen made a new idempotency key per press | Fixed: the key is kept for retries of the same count |
| 6 | The parts price split ignored the sale discount | Moot after 2: box lines carry no sale discount or coupon |
| 7 | Confirm and a till sale could lock rows in opposite order | Fixed: confirm locks the box variant with the parts |
| 8 | A damage left the other parts over-held | Fixed: their holds are trimmed, pgTAP |
| 9 | A confirm replayed with another count returned the first result | Fixed: refused (ST133). The few-qəpik value gap is open item 5 |

## Open items
1. Duplicating a box (`admin_duplicate_product`) makes a plain product copy without parts. #340.
2. The storefront shows a box like any product: no parts list or badge. After v1.
3. Stocktake shows a box like any item; counting boxes and their held parts is not explained on screen. After v1.
4. Old bundles cleanup: `bundles` tables, `/admin/bundles` routes, `BundlesPage.tsx`, `bundle-lines.ts`, the till
   bundles route and the `Admin.Nav.bundles` key. #341.
5. Parts out and boxes in can differ by a few qəpik of value per batch because each side rounds to 2 places. #342.
6. Audit log labels for the new actions (`create_gift_box`, batch and break actions) are not in the audit screen's
   label list, so they show their raw names.
7. `observability.test.ts` request id test times out (5 s) under the full unit run; it passes alone, also on main. #343.
8. #335 (S6) may no longer apply once box lines skip the sale discount; check when it is picked up.
9. A coupon amount saved in a cart before this change is checked again at checkout, so an old amount cannot be used.
