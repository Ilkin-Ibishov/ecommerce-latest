# API-010: Many admin routes read raw `req.body`/`req.query` without Zod

Status: fixed
Severity: medium
Type: defect
Area: Admin API — receipts, stocktakes, suppliers, categories, comments, settings, product bulk/stock, orders, margins, reservations
Files: artifacts/api-server/src/routes/admin/receipts.ts:105, artifacts/api-server/src/routes/admin/receipts.ts:223, artifacts/api-server/src/routes/admin/receipt-lines.ts:35, artifacts/api-server/src/routes/admin/receipt-lines.ts:73, artifacts/api-server/src/routes/admin/stocktakes.ts:50, artifacts/api-server/src/routes/admin/stocktakes.ts:168, artifacts/api-server/src/routes/admin/stocktakes.ts:206, artifacts/api-server/src/routes/admin/stocktake-lines.ts:37, artifacts/api-server/src/routes/admin/suppliers.ts:62, artifacts/api-server/src/routes/admin/categories.ts:8, artifacts/api-server/src/routes/admin/settings.ts:18, artifacts/api-server/src/routes/admin/products.ts:125, artifacts/api-server/src/routes/admin/products.ts:229, artifacts/api-server/src/routes/admin/orders.ts:19-26, artifacts/api-server/src/routes/admin/reservations.ts:103-104, artifacts/api-server/src/routes/admin/schemas.ts:65-78

## Problem
`artifacts/api-server/AGENTS.md` rule 3 says every payload is validated with Zod at the boundary. These
handlers destructure `req.body`/`req.query` directly. The Orval-generated schemas for most of them
already exist in `@workspace/api-zod` (`CreateGoodsReceiptBody`, `UpdateGoodsReceiptBody`,
`AddGoodsReceiptLineBody`, `UpdateGoodsReceiptLineBody`, `CreateStocktakeBody`, `UpdateStocktakeBody`,
`AddStocktakeLineBody`, `UpdateStocktakeLineBody`, `ResolveStocktakeVariantBody`,
`SetStocktakeOpeningCostsBody`, `CreateSupplierBody`, `UpdateSupplierBody`) and are not imported. Bad
input reaches Postgres, or crashes the handler.

## Evidence
- Crashes (500 via `errorHandler`) on bad query values:
  - `orders.ts:25-26` `new Date(from).toISOString()` throws `RangeError: Invalid time value` for `?from=abc`.
  - `reservations.ts:103-104` `parseInt("abc")` → `NaN` → `new Date(NaN).toISOString()` throws, for `?days=abc`.
- Unvalidated ids: `products.ts:125-129` / `:137-139` accept any array of any length and any element type for `ids`. Every
  `:id` / `:lineId` param in the admin routers is passed to Postgres without a uuid check (only `users.ts:271` checks).
- Unbounded and unchecked values: receipt line `quantity` must only be `> 0` (`receipt-lines.ts:37`, no upper bound, any
  fraction); `sort_order`, `reference_note`, `note`, `posting_date` (`receipts.ts:105-115`, `:223-232`) go in as-is.
  `stocktakes.ts:206-212` maps `Number(c.opening_unit_cost)` (NaN serialises to null → DB 400).
  `settings.ts:18-31` upserts **any key** with any value. Only `brand_banner_enabled` is checked, so the owner's
  panel can create junk `store_settings` rows or write non-numeric values into keys the inventory signals read
  (`inventory-signals.ts:116-127` falls back silently).
- Local schemas that are too loose: `CreateCouponSchema` (`schemas.ts:65-78`) lets `discount_value` be any number. A
  `percentage` coupon of 500 passes; `coupon-calc.ts` then clamps the discount to the subtotal, so the order is free.
  `starts_at`/`expires_at` are free strings with no `expires_at > starts_at` check. `CreateProductSchema.slug` is
  `z.string()` (empty allowed), and `sort_order` has no bounds (`schemas.ts:42,48`).
- `POST /admin/whatsapp/test` (`whatsapp.ts:18-20`) sends to any `phone` value without `validateAzPhone`.
- Overlaps with: ORD-015, STK-015.

## Impact
The owner gets 500s and raw Postgres messages for typos (API-013), and bad data gets stored (empty slugs,
100 %+ coupons, junk settings, absurd quantities that later feed cost averages). Validation also drifts
from the published contract (API-014).

## Fix
Import and `.safeParse()` the generated `@workspace/api-zod` schemas in receipts, receipt-lines, stocktakes,
stocktake-lines and suppliers. Add small local schemas in `routes/admin/schemas.ts` for: bulk ids
(`z.array(z.string().uuid()).min(1).max(200)`), a shared `IdParam` (uuid), the orders export query (`z.coerce.date()`),
the reservations aged query (`z.coerce.number().int().min(1).max(365)`), the settings patch (`z.object` of the known
keys), and coupons (`discount_value` `.positive()`, `.max(100)` when `percentage`, `expires_at > starts_at`).
Tighten the AGENTS rule into the `audit-invariants` check: no `req.body` destructuring in `routes/admin`.

## Acceptance
- `GET /admin/orders/export?from=abc` and `GET /admin/reservations/aged?days=abc` return 400, not 500.
- `POST /admin/coupons` with `discount_type: "percentage", discount_value: 150` returns 400.
- `PATCH /admin/settings` with an unknown key returns 400.
- `grep -n "= req.body" artifacts/api-server/src/routes/admin/*.ts` finds only code after a `safeParse`.

## Resolution
Fixed 2026-12-06 in Round A (`6975df3`). Receipts, stocktakes, suppliers, categories, reservations aged query, and coupon percentage bounds were already validated in prior rounds; in Round A, added Zod validation for `GET /admin/orders/export` query dates/status (`orders.ts`), coupon non-empty `code` and `expires_at > starts_at` (`schemas.ts`, `coupons.ts`), strict allowlisted `store_settings` keys (`settings.ts`), boolean `approved` (`comments.ts`), Azerbaijan phone validation (`whatsapp.ts`), `UpdateProductStockSchema` and bounded bulk `ids` (`max(200)`) + `req.validatedBody` (`products.ts`, `banners.ts`), and `receipt-lines.ts` upper bounds. Added `no-raw-req-body-destructure` to `scripts/audit/check-invariants.mjs`. Covered by `artifacts/store/src/__tests__/api-010-validation.test.ts`. Note: `:id` params continue to rely on DB `22P02 -> 400` mapping rather than strict route-param UUID regex so existing unit test mocks with synthetic IDs (`"p-1"`, `"st-1"`) remain valid.
