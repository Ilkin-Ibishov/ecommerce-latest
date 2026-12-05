# ORD-004: Editing a coupon silently resets its per-user limit, scope and start date

Status: open
Severity: high
Type: bug
Area: Coupons / admin coupons API
Files: artifacts/api-server/src/routes/admin/coupons.ts:37-47, artifacts/api-server/src/routes/admin/schemas.ts:80-82, artifacts/store/src/pages/admin/CouponsPage.tsx:14, artifacts/store/src/pages/admin/CouponsPage.tsx:37-43, artifacts/api-server/src/routes/orders.ts:240

## Problem
`PATCH /admin/coupons/:id` is declared a partial update (`UpdateCouponSchema = CreateCouponSchema.partial()`), but the handler writes every column and turns each missing field into `null` (or `"global"` for scope). The edit form never sends `max_uses_per_user`, `scope`, `scope_ids` or `starts_at`, so saving any edit (even a description change) erases them. `max_uses_per_user` is enforced at checkout, so the per-customer cap disappears.

## Evidence
- `coupons.ts:40-45` — `min_order_amount: min_order_amount ?? null, max_uses: max_uses ?? null, max_uses_per_user: max_uses_per_user ?? null, scope: scope ?? "global", scope_ids: scope_ids ?? null, …, starts_at: starts_at ?? null, expires_at: expires_at ?? null`
- `schemas.ts:80-82` — comment "Update is a partial … every subset of the create payload is valid."
- `CouponsPage.tsx:14` `EMPTY` has no `max_uses_per_user`, `scope`, `scope_ids`, `starts_at`; `:40-42` sends `{ ...form }`.
- `orders.ts:240` — checkout enforces `couponData.max_uses_per_user`.

## Impact
A "one per customer" coupon becomes unlimited per customer after any edit — direct revenue loss; a scoped coupon becomes global. Nothing tells the owner.

## Fix
In `coupons.ts` PATCH, build the update object only from keys present in the validated body (`req.validatedBody`), never defaulting absent keys. Optionally expose `max_uses_per_user` in the form, since it cannot be set from the UI today.

## Acceptance
- PATCH `{ description: "x" }` leaves every other column unchanged (API unit/integration test).
- Editing a coupon in the UI preserves `max_uses_per_user`.
