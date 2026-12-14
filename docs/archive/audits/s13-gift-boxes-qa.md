# Slice S13 gift boxes: QA plan

Spec `docs/archive/tasks/s13-gift-boxes.md`. One row per acceptance criterion.

| # | Check | Where |
|---|---|---|
| 1 | Owner creates a box (kind `bundle`, one variant, 2–20 parts, barcode row); seller refused | pgTAP `s13_gift_boxes.test.sql`; `s13-gift-boxes.integration.test.ts` |
| 2 | Parts list locked with stock or an open batch (ST131) | pgTAP |
| 3 | Plan reserves all or none; short parts give `max_boxes` and `short` (ST132) | pgTAP; integration |
| 4 | Assembly holds lower available, stay on hand, cannot be changed outside a batch (ST138) | pgTAP |
| 5, 6 | Confirm: parts out, boxes in at the summed cost, worked numbers, idempotent key, same key with another count refused, parts gone refused (ST133) | pgTAP; integration |
| 7 | Damage writes off from the hold, recomputes lost, trims the other holds | pgTAP |
| 8 | Close releases the rest; cancel only with no box confirmed; owner only | pgTAP; integration |
| 9 | Break k boxes ≤ free stock (ST135); parts back; loss row | pgTAP; integration |
| 10, 11 | Box sells as one line, cost frozen, parts kept with the price split | pgTAP; integration (receipt `parts`) |
| 12 | Till refuses more than on hand (ST136) and a seller below price (ST137), also on a hold | pgTAP; integration |
| 13 | Coupons skip box lines; minimum counts the whole cart; `/coupons/validate` with `items` | `s13-gift-boxes.test.ts`; integration |
| 13 | Till sale discount skips box lines | `s13-gift-boxes.test.ts` (`priceCounterSale`) |
| 14 | Gift boxes page and box page: form rules, refusal wording | `s13-gift-boxes.test.ts`; review |
| 15 | Till lookup `box_parts`, receipt lists parts | integration; review |
| all | Every new admin route has a guard row and is in OpenAPI and the route list | `admin-route-guards.test.ts`, `admin-routes.test.ts`, `audit:invariants` |
| RLS | New tables have RLS and tenant policies | pgTAP `tenant_isolation_catalog.test.sql` |

Local runs on 2026-12-14: pgTAP 1351 of 1351 (S13 file 96), API integration 1569 passed and 5 skipped before the audit
fixes, typecheck and unit tests green apart from the load timeout in `observability.test.ts` (open item).
