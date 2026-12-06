# SHL-017: OTP sign-in recovery path only searches the first 1000 auth users

Status: fixed
Severity: low
Type: bug
Area: API `routes/auth.ts` (admin and customer phone sign-in)
Files: artifacts/api-server/src/routes/auth.ts:65-95

## Problem
When no `public.users` row matches the phone and `auth.admin.createUser` fails (user already
exists in Supabase Auth), the handler looks the user up with a single
`listUsers({ perPage: 1000 })` page. Any auth user beyond the first 1000 is not found and the
sign-in fails with 500.

## Evidence
- `auth.ts:79` — `await admin.auth.admin.listUsers({ perPage: 1000 })` — first page only, no loop.
- `:86-89` — `if (!found) { res.status(500).json({ error: createErr.message }); return; }`.
- The path is reached when a phone is stored in a legacy format in `public.users` (comment at
  `:97-99` says such rows exist) or the public row is missing.

## Impact
Once the shop has more than 1000 accounts, a staff member or customer in that state cannot sign
in at all ("Session creation failed"/500), including an owner locked out of the admin.

## Fix
Look the user up directly instead of scanning: query `auth.users` by phone via a
`SECURITY DEFINER` function callable by `service_role`, or page through `listUsers` until found.
Normalise legacy phones in `public.users` so the first lookup hits.

## Acceptance
- Integration test: with 1001+ auth users and the target on page 2, `/auth/otp/verify` returns a session.

## Resolution
Closed 2026-12-06 in Round C. Added `find_auth_user_id_by_phone` RPC (`20261206160100_find_auth_user_by_phone.sql`, `SECURITY DEFINER`, `service_role`-only) and paginated fallback (`listUsers({ page, perPage: 1000 })`) in `routes/auth.ts` so OTP sign-in recovery finds existing auth users past user #1000. Verified in `supabase/tests/otp_atomic_limits.test.sql` and `artifacts/store/src/__tests__/api-009-shl-017-auth.test.ts`.
