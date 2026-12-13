# Session secret and atomic order placement

Source: architecture audit 2026-12-07, findings S2 and L2. Owner decision: decide and continue, small PRs.

## 1. Sessions without a master secret (S2)
Problem: `/auth/otp/verify` set each user's password to `HMAC(SESSION_SECRET, userId)` and signed in with it. One leaked
secret opens every account of every store.

Decision: after the OTP check, the server calls `auth.admin.generateLink({type:"magiclink", email})` (no mail is sent) and
redeems the returned `hashed_token` with the anon client's `verifyOtp`. No password is set or derived. The per-store
address `<digits>.<store_id>@phoneauth.internal` is unchanged, so existing users keep their account and need no
re-registration. The local OTP bypass (`DEV_LOGIN_PHONES`, PR 129) lives in `lib/otp.ts` before this step and is untouched.
Trade-off: two Auth calls instead of two; each token is single-use and short-lived. Rejected: a per-store key id in the
HMAC (still a secret that can mint passwords).
Migration `20261207280000` blanks the stored derived passwords of `@phoneauth.internal` users. Until it runs on the host
(it is after `host-migrate-cutoff.txt`) old passwords stay stored but nothing signs in with them.
`SESSION_SECRET` is no longer used for sign-in; `session-secret.ts` stays (marked deprecated) because boot and tests still
reference it. Removing the boot requirement is a follow-up.

## 2. place_order in one transaction (L2)
Problem: stock, order, items, history, coupon counter and usage were separate round trips with manual delete/restock
compensation; `used_count = read + 1` loses increments under concurrency.

Decision: `public.place_order(...)` (SECURITY DEFINER, one call = one transaction). The API still validates and prices
(tested TS libs) and passes the order header, priced item snapshots and the coupon id. Inside: lock the coupon row
(`FOR UPDATE`), re-check active, expiry, global cap and per-user cap, `used_count = used_count + 1`, call
`decrement_order_stock`, insert order, items, status history and coupon usage. Any failure raises and rolls back
everything, so no compensation code is needed. Errors use `RAISE ... USING ERRCODE`/message `coupon_user_limit` and
`coupon_limit`; stock errors keep their `ST0xx` codes. Store scope: no explicit store id; inserts rely on the column
default, and the store_api write guard and composite foreign keys apply as before.
Transition: the migration is after the host cutoff, so the host DB will not have the function until the cutoff is raised.
The route falls back to the previous flow only when PostgREST reports the function missing, so the test site keeps working.
Remove the fallback (`lib/place-order-legacy.ts`) when the cutoff passes `20261207280100`.
