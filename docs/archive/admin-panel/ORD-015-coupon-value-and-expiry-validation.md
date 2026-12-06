# ORD-015: Coupons accept percentages over 100 and expire at the start of the chosen day

Status: fixed
Severity: medium
Type: business
Area: Coupons / CouponsPage + coupon schema
Files: artifacts/api-server/src/routes/admin/schemas.ts:65-78, supabase/migrations/20261130061537_remote_schema.sql:256, artifacts/store/src/pages/admin/CouponsPage.tsx:40, artifacts/store/src/pages/admin/CouponsPage.tsx:86-92, artifacts/api-server/src/lib/coupon-calc.ts:23-29, artifacts/api-server/src/routes/coupons.ts:23

## Problem
`discount_value` is `z.number()` with no upper bound and the DB only checks `> 0`, so a percentage coupon of 150 (a typo for 15) is accepted and `calculateDiscount` clamps it to the whole subtotal — free goods. The expiry `<input type="date">` value `YYYY-MM-DD` is converted with `new Date(value).toISOString()`, i.e. UTC midnight at the *start* of that day (04:00 in Baku), and checkout rejects when `expires_at <= now`, so a coupon "expiring 31 Dec" stops working early on 31 Dec. `max_uses`/`min_order_amount` also accept fractions and negatives typed by hand.

## Evidence
- `schemas.ts:69` `discount_value: z.number()`; `:71` `max_uses: z.number().nullable().optional()`.
- `remote_schema.sql:256` only `CHECK (discount_value > 0)`.
- `coupon-calc.ts:24` `discount = (subtotal * coupon.discount_value) / 100;` `:29` `Math.min(discount, subtotal)`.
- `CouponsPage.tsx:40` `expires_at: form.expires_at ? new Date(form.expires_at).toISOString() : null`.
- `coupons.ts:23` `if (coupon.expires_at && new Date(coupon.expires_at) <= now)`.

## Impact
One mistyped value gives away whole orders; customers holding a coupon for "until the 31st" are refused on the 31st.

## Fix
In `CreateCouponSchema` refine: percentage `discount_value` ≤ 100, `max_uses`/`max_uses_per_user` positive integers, `min_order_amount` ≥ 0. Store expiry as the end of the selected day in the shop's timezone (or compare by date), and show the same rule in the form.

## Acceptance
- POST with `discount_type: "percentage", discount_value: 150` returns 400.
- A coupon saved with expiry 2026-12-31 validates at 2026-12-31 20:00 Asia/Baku.

## Resolution
- Updated `artifacts/api-server/src/routes/admin/coupons.ts`:
  - Added `ValidatedCreateCouponSchema` and `ValidatedUpdateCouponSchema` refinements rejecting `discount_value <= 0`, `discount_type === "percentage"` with `discount_value > 100`, negative `min_order_amount`, and non-integer/non-positive `max_uses` / `max_uses_per_user` with HTTP 400.
  - Added `normalizeCouponExpiresAt` so date-only `YYYY-MM-DD` expiries are stored as `23:59:59.999+04:00` (ISO UTC) instead of midnight start-of-day.
- Updated `artifacts/store/src/pages/admin/CouponsPage.tsx`:
  - Added `validateCouponForm` client-side validation and `max={100}` / `step={1}` input bounds.
  - Added `toCouponEndOfDayIso` so date-only `expires_at` values submit as `23:59:59.999+04:00` (`YYYY-MM-DDT19:59:59.999Z`).
- Added unit tests in `artifacts/store/src/__tests__/ord-cnt-wave2c-medium.test.ts`.
