# Password sign-in: open items and audit

Slice: phone and password sign-in with WhatsApp reset (Ilkin, 2026-12-14 10:00). Design:
`docs/archive/design-notes/password-sign-in.md`. Rule: `docs/rules/01-stores-and-accounts.md` §1. Decision row:
`docs/decisions.md` (2026-12-14).

## Waiting on Ilkin

1. Customers' password: optional (built, recommended) or required. One switch: the storefront windows pass no
   `requirePassword` today; passing it makes the password required there too. Design note question 1.

## Open after this PR (not v1 blockers)

2. `/public/signup/otp` answers "phone already used" for a phone that owns a store, which tells a stranger the phone
   has a store. Kept because the sign-up page needs it.
3. `auth_events` has no retention purge and no owner screen yet (server only). Plan: purge after 180 days, owner list
   of sign-ins and resets in admin.
4. Owner second step (authenticator app) and a WhatsApp notice on sign-in from a new device: after v1.
5. A read that goes straight to the database with an old access token keeps working until the token expires (at
   most an hour) after a reset or removal. The API refuses it at once.
6. No "change password" screen for a signed-in user yet: they use "forgot password" (a code) instead.
7. Breached-password check (Have I Been Pwned range API) not added; the local list of 2105 common passwords is used.
8. The 20 codes a day per address limit is kept in memory per API instance; with more instances it is per instance.
   The per-phone and per-store daily caps are in the database and hold across instances.
9. The API still accepts a code sign-in without a password for staff (as strong as a reset). Only the admin window
   insists on a password. Refusing it in the API needs the integration test helpers to send a password first.

10. Docs size budget: non-archive docs are at 349889 of 350000 bytes after this PR, so the next PR that adds a
    docs line must first move a finished note to `docs/archive/`.
11. Test cleanup logs "Failed to delete auth user" for several suites (seen before this PR too, e.g. stock tests);
    left test users in the local database, no test failure.

## Audit (end of slice)

- Password never logged or returned; only the hash is stored (`scrypt$14$8$5$…`), compared with `timingSafeEqual`.
- One 401 for unknown phone, no password and wrong password; a dummy hash check keeps the timing the same.
- The strength check runs before the code is used, so a weak password does not burn the code.
- New tables: RLS on, no grants to anon, authenticated or store_api; store guards as on every tenant table;
  `user_passwords` and `password_login_throttle` are left out of the store export, `auth_events` and `otp_send_log`
  are exported.
- Ending sessions deletes the user's `auth.sessions` rows; requireUser asks Auth, which refuses a token whose session
  is gone (integration test `password-sign-in.integration.test.ts`).
