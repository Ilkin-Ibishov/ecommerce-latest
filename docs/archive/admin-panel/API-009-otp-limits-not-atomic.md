# API-009: OTP attempt limit and send limits can be raced (admin login brute force, message pumping)

Status: fixed
Severity: medium
Type: security
Area: Admin auth — OTP login used by owner and staff
Files: artifacts/api-server/src/lib/otp.ts:71-96, artifacts/api-server/src/lib/otp.ts:145-169, artifacts/api-server/src/routes/auth.ts:14-28, artifacts/api-server/src/routes/auth.ts:32-43, artifacts/api-server/src/middlewares/rateLimits.ts:16-24

## Problem
Owner and staff sign in with the same 6-digit WhatsApp OTP as customers. The per-code limit of 5 guesses
is read-then-write: `verifyOTP` reads `attempts`, writes `attempts + 1`, then compares the hash. Parallel
verify requests all read the same count, so a burst gets far more than 5 guesses at one code. The send
limit has the same shape: `checkRateLimit` counts recent `otp_requests`, then `createOTP` inserts, so
parallel requests all pass the hourly limit and the cooldown. The only other guard is the per-IP
`authRateLimit` (10/min), which does not limit an attacker who spreads requests across IPs.

## Evidence
- `otp.ts:147-153` selects the latest code; `:158` `if (otp.attempts >= MAX_VERIFY_ATTEMPTS)`; `:163`
  `update({ attempts: otp.attempts + 1 })` (absolute value, no `.eq("attempts", otp.attempts)`); `:165` hash compare.
- `otp.ts:82-95` counts rows in the last hour/minute; `auth.ts:22-27` then `createOTP` and `sendWhatsAppOTP`. There is no
  unique constraint or lock that serialises them.
- `rateLimits.ts:16-24` is per IP only. `auth.ts:33-36` does not check that `code` is a 6-digit string. A
  non-string `code` reaches `createHash().update(code)` (`otp.ts:51`), which throws on a number → 500.

## Impact
An admin account is worth much more than a customer one: it can change roles, prices, stock and
coupons. The 5-guess limit is what makes a 6-digit code safe. If the limit can be raced, the code is
much weaker. The send race also lets anyone trigger many WhatsApp messages (cost, spam) to an
admin's phone.

## Fix
Make the attempt atomic in SQL: one RPC `consume_otp_attempt(p_phone, p_code_hash)` that does
`UPDATE otp_requests SET attempts = attempts + 1 WHERE id = (latest live row) AND attempts < 5 RETURNING code_hash`.
It compares inside the same statement and deletes on success. For sends, enforce the cooldown in the
insert, using a `SELECT ... FOR UPDATE` on a per-phone row or a check inside one RPC. Validate the
`/auth/otp/verify` body with Zod (`phone` string, `code` `/^\d{6}$/`). Add a per-phone limiter key next to
the per-IP one.

## Acceptance
- 50 parallel wrong verifies against one code make the 6th and later attempts fail with `max_attempts`, and the code is consumed (api-integration test).
- 10 parallel `/auth/otp/request` for one phone create at most one `otp_requests` row.
- `POST /auth/otp/verify` with `code: 123456` (number) returns 400.

## Resolution
Closed 2026-12-06 in Round C. Added `request_otp_code` and `consume_otp_attempt` Postgres RPCs (`20261206150000_atomic_otp_rpcs.sql`) using transaction-scoped advisory locks and atomic attempt locking (`code_hash = ''` on the 5th wrong attempt), added `authPhoneRateLimit` in `rateLimits.ts`, and added Zod validation (`RequestOtpSchema`, strict 6-digit string `VerifyOtpSchema`) on `/auth/otp/request` and `/auth/otp/verify`. Verified in `supabase/tests/otp_atomic_limits.test.sql` (pgTAP), `artifacts/store/src/__tests__/api-009-shl-017-auth.test.ts`, and `otp-verify-500.*.test.ts`.
