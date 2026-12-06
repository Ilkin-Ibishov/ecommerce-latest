# API-006: Admin writes answer `success: true` when the database rejected them

Status: fixed
Severity: high
Type: defect
Area: Admin API — products, categories, banners, comments, coupons, settings, orders, receipts
Files: artifacts/api-server/src/routes/admin/products.ts:129, artifacts/api-server/src/routes/admin/products.ts:139, artifacts/api-server/src/routes/admin/products.ts:152, artifacts/api-server/src/routes/admin/products.ts:220, artifacts/api-server/src/routes/admin/categories.ts:21-29, artifacts/api-server/src/routes/admin/banners.ts:32, artifacts/api-server/src/routes/admin/banners.ts:43, artifacts/api-server/src/routes/admin/comments.ts:10, artifacts/api-server/src/routes/admin/comments.ts:17, artifacts/api-server/src/routes/admin/coupons.ts:39, artifacts/api-server/src/routes/admin/coupons.ts:50, artifacts/api-server/src/routes/admin/settings.ts:31, artifacts/api-server/src/routes/admin/orders.ts:235, artifacts/api-server/src/routes/admin/receipts.ts:125, artifacts/api-server/src/routes/admin/receipts.ts:239, artifacts/api-server/src/routes/admin/receipt-lines.ts:58, artifacts/api-server/src/routes/admin/receipt-lines.ts:92

## Problem
Many admin write handlers `await` the Supabase call and never read `{ error }`. They then write an audit
row and answer `{ success: true }`. A missing row (no 404) or a rejected write (FK, CHECK, UNIQUE,
invalid uuid) is reported to the owner as done.

## Evidence
Writes whose `error` is never read (`grep -n "^\s*await (" routes/admin/*.ts`):
- products.ts:129 bulk-flag update, :139 bulk delete, :152 product update, :173 variant update, :177/:193 cost writes,
  :201-211 translations/images/categories/specs replace, :220 single delete, and the create/duplicate child inserts
  :85, :92, :104-113, :295-310.
- categories.ts:12, :21, :22, :23, :29; banners.ts:32, :43; comments.ts:10, :17; coupons.ts:39, :50.
- settings.ts:31 `upsert(rows)`; orders.ts:235 `admin_notes` update; users.ts:161 phone update.
- receipts.ts:125 and :239 (`goods_receipt_costs`); receipt-lines.ts:58 and :92 (`goods_receipt_line_costs`):
  the owner's cost entry can fail while the line is saved and the response echoes the cost.

Concrete case: `DELETE /admin/products/:id` on any product that ever moved stock. `stock_movements`,
`goods_receipt_lines`, `reservations`, `stocktake_lines`, `counter_sale_lines` and `bundle_lines` reference
`product_variants` with `ON DELETE RESTRICT` (`schema.snapshot.txt:415,444,482,555,571,578`), so the cascade
from `products` fails. The route still answers `{ success: true }` and writes a `delete_product` audit row
(products.ts:217-222). The bulk delete is the same and reports `count: ids.length` (products.ts:139-141).
A product update with a duplicate `slug`/`sku` (`products_slug_key`, `products_sku_key`) also "succeeds".
- Overlaps with: CAT-005, CAT-007, CNT-007.

## Impact
The owner believes a product was deleted, a coupon disabled, a setting saved or a cost recorded, and
acts on that. The audit log records actions that never happened, so it cannot be trusted in a dispute.

## Fix
In every listed handler destructure `{ error }` (and `{ data }` with `.select("id")` for update/delete),
answer 404 when no row matched, 409 for `23505`/`23503`, and 400/500 otherwise. Write the audit row only
after a successful write. Product delete should answer 409 "product has history — archive it instead".

## Acceptance
- `DELETE /admin/products/:id` for a product with a stock movement returns 409 and writes no audit row (api-integration test).
- `PATCH /admin/coupons/<unknown uuid>` returns 404.
- `PATCH /admin/settings` with a failing upsert returns a non-2xx.
- No `await (…admin…).from(...)` write in `routes/admin/` discards its result.

## Progress (2026-12-06)
Done for the CAT, STK and ORD routers (`docs/archive/admin-panel/notes/`). Still open: check the CNT routers (`banners`, `comments`, `settings`, `users`) and `receipt-lines` against this finding, then close it.

## Resolution
Closed 2026-12-06 in Round A (`0cc53bd`). Verified `banners.ts`, `comments.ts`, `settings.ts`, and `receipt-lines.ts` already check Supabase errors and row matches (`404`/`sendDbError`) before answering or auditing, and fixed the remaining discarded phone-normalization update error in `artifacts/api-server/src/routes/admin/users.ts` (`sendDbError` when `.update({ phone: canonicalPhone })` fails). Covered by `artifacts/store/src/__tests__/cnt-009-api-006-users-route.test.ts` alongside the existing CAT/STK/ORD/CNT error tests.
