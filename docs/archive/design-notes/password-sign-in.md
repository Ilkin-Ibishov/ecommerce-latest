# Phone and password sign-in

Ilkin asked on 2026-12-14 that every user (owner, seller, courier, customer) sets a password when they first sign
up and then signs in with phone and password. A WhatsApp code stays for sign-up (proving the phone) and for a
forgotten password. Goal: fewer WhatsApp codes (each store's UltraMsg instance sends them, and heavy sending to
strangers can get the store's WhatsApp number banned) and a faster repeat sign-in, with no new way in for an attacker.

## What exists

- `POST /auth/otp/request` and `/auth/otp/verify` (`routes/auth.ts`). Codes: 6 digits, 10 minutes, single use, 5
  tries on the latest code, stored as SHA-256 in `otp_requests`; 60 s cooldown and 5 per hour per (store, phone),
  atomic in `request_otp_code` / `consume_otp_attempt`. Express limits: 10 auth requests a minute per IP and per phone.
- Auth users are passwordless. Each has an internal address `<digits>.<store_id>@phoneauth.internal`; the server
  creates the user (public sign-up is off, S16) and mints a session through a magic-link token it redeems itself.
- One `LoginModal` serves the storefront, checkout (online checkout asks for sign-in) and the admin gate.
- Staff are added by the owner by phone (`POST /admin/users`) and have no secret until they sign in.
- Rule §1 says removing a staff member ends their sessions at once. Nothing ends a session today.

## Decision: our own password table, not the Auth password

The password hash lives in `public.user_passwords` and the API checks it. The Auth user stays passwordless. Reason:
Supabase's password grant is reachable with the public anon key, and the internal address is guessable from a phone
and a store id. An Auth password would let an attacker skip every limit, throttle and audit row below.

Hash: `scrypt` from `node:crypto` (no new package), OWASP-equivalent settings N=2^14, r=8, p=5 (16 MiB per hash, so
parallel sign-ins cannot exhaust a small Railway box), 16-byte random salt, 32-byte key. Stored as
`scrypt$<logN>$<r>$<p>$<salt>$<key>` (base64url), compared with `timingSafeEqual`. A hash with old settings is
rewritten at the next good sign-in.

## Flows

1. **Sign in:** phone + password, `POST /auth/password/login`. One answer for an unknown phone, an account without a
   password and a wrong password (`401 invalid_credentials`).
2. **Sign up, forgotten password, first password of an existing user:** one flow. Phone → WhatsApp code → code and
   new password on the same screen → `POST /auth/otp/verify` with `new_password`. The password rules are checked
   before the code is used, so a weak password does not burn the code.
3. **Reset** (the account already had a different password): every session of the user ends, the login throttle
   clears, an audit row is written and WhatsApp says "your password was changed; if it was not you, reset it now".
   A first password or a new password equal to the current one is a plain sign-in: no notice, no session ends.
4. **Code only** (`/auth/otp/verify` without `new_password`) still works, as today. It is as strong as a reset, so it
   opens nothing new, and the API does not refuse it for staff. The window decides: in admin (`requirePassword`) the
   password is required on the first screen and the code screen always sets a new one; in the storefront an empty
   password sends a code, and the code screen offers an optional password (question 1 below). The answer of a code
   sign-in carries `has_password`.
5. A reset never changes the phone. The phone is the account.

## Staff and owner

- A new seller or courier signs in the first time through flow 2 and sets their own password. The owner never sees
  or sets it.
- `POST /admin/users/:id/reset-password` (owner only, seller or courier only): deletes the password and ends their
  sessions. They set a new one with a code. Audited.
- Making a seller or courier a customer (removing them) ends their sessions (rule §1).
- The owner's account is as strong as their phone, as today. After v1: an optional second step for the owner (an
  authenticator app) and a WhatsApp notice on a new device. The recovery-phone rule (§1) is unchanged.

## Ending sessions

`public.revoke_user_sessions(p_user_id uuid)` (SECURITY DEFINER, service_role only) deletes the user's rows in
`auth.sessions`; their refresh tokens go with them. Our API checks every token with Auth (`getUser`), which refuses
a token whose session is gone, so API access ends at once. A read that goes straight to the database with an old
access token keeps working until that token expires (at most an hour).

## Abuse cases and defences

| # | Abuse | Defence |
|---|---|---|
| 1 | Code pumping: requesting codes for many numbers to cost the store money or get its WhatsApp number banned | Existing 60 s cooldown and 5/hour per (store, phone); new 10/day per (store, phone); an IP that asks for more than 20 codes in 24 hours, across all stores, is blocked (`auth_ip_blocks`, Ilkin 2026-12-14, see below); new daily cap per store (300, `OTP_STORE_DAILY_CAP`); codes go only to Azerbaijani mobile prefixes (10, 50, 51, 55, 60, 70, 77, 99) |
| 2 | Guessing a code | 5 tries per code, 5 minutes (Ilkin 2026-12-14; was 10), single use, latest code only; with 10 codes a day that is 50 guesses in a million |
| 3 | Finding out which phones have accounts | Same login answer for every failure, a dummy hash check when there is no account (same timing); a code is sent to any number, as today; the throttle is kept per phone whether or not an account exists |
| 4 | Password guessing on one account, credential stuffing, spraying | 10 tries a minute per IP and per phone (existing); after 5 wrong passwords in a row the phone waits 15 minutes, then 30, then 60 (`password_login_throttle`); a good sign-in or a reset clears it |
| 5 | Locking a victim out with wrong passwords | A delay, never a hard lock, and the code flow always works and clears the delay |
| 6 | Weak or common password | 8 to 128 characters; refused if in the common-password list (`artifacts/api-server/src/lib/common-passwords.ts`, 2105 entries), if it holds the phone's 9 digits, if it is one repeated character or a simple run (12345678, qwerty12) |
| 7 | Stolen session sets a password | No endpoint sets a password from a session alone; only a fresh code can |
| 8 | Phone or WhatsApp takeover (SIM swap, a recycled number) | Same exposure as today (the code is the root). The reset notice goes to WhatsApp and the audit log records it; the owner can reset a seller and remove them (sessions end); owner second step after v1 |
| 9 | Going around the API to Supabase Auth | Auth users have no password, public sign-up is off |
| 10 | Leaked database | scrypt hashes with salts; codes expire in 5 minutes; the password table has RLS and no grants to anon or authenticated |
| 11 | Former staff keep access | Removal and owner reset end their sessions |

The platform sign-up code (`/public/signup/otp`) still answers "phone already used" for a phone that owns a store.
That tells a stranger the phone has a store; it is kept because the sign-up page needs it (open item).

## IP block (Ilkin, 2026-12-14)

Ilkin: an IP that asks for more than 20 codes in a day is blocked from the system, and he unblocks it from his admin
page (after v1). Built: `otp_ip_gate` logs every code request with its IP in `otp_ip_log` and counts the last 24 hours
across all stores, so the count holds across API instances and shops. The 21st request writes a row to
`auth_ip_blocks` and an `ip_blocked` row to `auth_events`. The block stays until `unblocked_at` is set; the row stays as
the record. Test phones and the CI run with auth limits off do not count.

Scope, decided by Claude: a blocked IP cannot ask for a code, check a code, sign in with a password or sign up
(`ipBlockGuard` answers 403 `ip_blocked`). Shop pages and people already signed in on that IP keep working, because
Azerbaijani mobile carriers put many customers behind one shared IP, and a whole-site block would shut a shop for
all of them. Widening it to every route is one middleware line. Both checks fail open on a database error.
Unblock until the admin page exists: `update public.auth_ip_blocks set unblocked_at = now() where ip = '<ip>' and
unblocked_at is null;` in the Supabase SQL editor.

## Audit log

`public.auth_events(store_id, user_id, event, ip, created_at)`: `password_login_ok`, `password_login_failed`,
`password_login_throttled`, `password_set`, `password_reset`, `otp_login`, `staff_password_reset`,
`sessions_revoked`. Server only for now (no policies); an owner screen and a retention purge come after v1.

## Database (one migration per concern)

1. `user_passwords(user_id pk → users, store_id, password_hash, updated_at)`, RLS, no client grants.
2. `password_login_throttle(store_id, phone, failed_count, blocked_until, updated_at)`, two functions to check and
   record, service_role only.
3. `auth_events`, RLS, no client grants.
4. `revoke_user_sessions(uuid)`, service_role only.
5. `otp_send_log(store_id, phone, created_at)` and `request_otp_code` with the daily caps; rows older than two days
   are deleted as the store sends.

All apply to an empty database and to one with rows: nothing is backfilled, and existing users simply have no
password yet.

## Questions for Ilkin

1. Customers: password required (his message) or optional ("continue without a password" at checkout)? Recommended:
   optional for customers, required in admin. Online checkout already asks for sign-in, and a one-time buyer who must
   invent a password may leave the cart. Built so it is one setting either way.
