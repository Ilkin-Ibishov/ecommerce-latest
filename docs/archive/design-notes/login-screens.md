# Login screens on the design canvas (admin and platform)

The canvas "E-commerce UI Redesign" (live version 1797353774-7b72) gets four sign-in boards, desktop and phone. They
show the rules that already exist; they add no new rule. Built by Claude on the owner's ask of 2026-12-15 ("login
pages for the admin panel and the platform panel").

## Boards

| Board | Page | Shows |
|---|---|---|
| 69 `AdminLogin` (1440x900) | admin-magaza | Store admin sign-in for owner, seller and courier |
| M25 `MAdminLogin` (390x844) | admin-telefon | The same on a phone |
| 70 `PlatformLogin` (1440x900, dark) | platforma | Platform owner sign-in |
| M26 `MPlatformLogin` (390x844, dark) | platforma | The same on a phone |

Each board has a "Nümunə vəziyyət" chip row to switch states; the forms also work (a wrong password is `x`; code
`000000` is a wrong code).

## Admin sign-in (69, M25): follows `docs/rules/01-stores-and-accounts.md` and `docs/archive/design-notes/password-sign-in.md`

- Phone and password. One answer for every failure: "Nömrə və ya parol səhvdir." (no hint which part was wrong).
- The page lives on the store's own address, so it shows the store ("Gül Dükanı · admin"); there is no store picker
  (one account and phone per store, rule §1).
- 5 wrong passwords in a row: a wait of 15 minutes, then 30, then 60; never a hard lock. A WhatsApp code that sets a
  new password clears the wait.
- Forgot password and first sign-in of a new seller or courier use one flow: phone, WhatsApp code (6 digits, 5
  minutes, 5 tries, resend after 60 s), then code and new password on one screen. A weak password is refused before
  the code is used. The owner never sees or sets a staff password.
- A changed password ends all sessions and sends a WhatsApp notice.
- States: sign in, wrong password, wait, forgot, code and new password, first sign-in, signed in, session ended.

## Platform sign-in (70, M26): follows the code in `routes/platform/auth.ts` and `lib/platform/session.ts`

- A separate platform account (e-mail and password), then a 6-digit authenticator code (Supabase TOTP). A store
  account does not work here.
- First sign-in of an account shows the authenticator set-up (QR and manual key), then the code.
- A failure never says which step failed; every attempt goes to the platform audit log.
- Session: 8 hours at most, 15 minutes idle (`SESSION_MAX_LIFETIME_MS`, `SESSION_IDLE_TIMEOUT_MS`).

## Not decided (do not build from the boards)

- Platform: a wait or lock after failed attempts and recovery codes are not in the code; the boards show neither.
- Whether the platform sign-in is on `/platform` of the same host or its own address is not shown.

## Correction

A first version published earlier on 2026-12-15 asked for a WhatsApp code at every sign-in and a store picker; that
contradicted the 2026-12-14 decision and was replaced within the hour. Anyone who saved that version should discard it.
