# ORD-016: Cancelling an order does not give back its coupon use

Status: open
Severity: low
Type: business
Area: Orders / order status API
Files: artifacts/api-server/src/routes/admin/orders.ts:160-173, artifacts/api-server/src/routes/orders.ts:262-289

## Problem
Checkout increments `coupons.used_count` and inserts a `coupon_usages` row. The admin cancel path restores stock but leaves both untouched, so a cancelled order still counts against the coupon's global `max_uses` and the customer's `max_uses_per_user`.

## Evidence
- `orders.ts:263-268` `.update({ used_count: (couponData.used_count ?? 0) + 1 })`; `:285-289` `coupon_usages` insert with `order_id`.
- `admin/orders.ts:160-173` cancel branch: only `incrementStock` + `writeAudit`; no reference to `coupon_id`, `used_count` or `coupon_usages`.

## Impact
A customer whose order the shop cancelled (out of stock, wrong address) cannot reuse a one-per-customer coupon; limited coupons run out on orders that never happened.

## Fix
In the cancel RPC proposed in ORD-002, when the order has `coupon_id`, delete its `coupon_usages` row and decrement `used_count` (not below 0) in the same transaction. Decide explicitly whether this applies to cancellations only or also to `refused_at_delivery`.

## Acceptance
- Cancelling an order that used a coupon lowers `used_count` by 1 and removes its `coupon_usages` row (integration test).
