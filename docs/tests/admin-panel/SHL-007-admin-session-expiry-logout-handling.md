# SHL-007: Admin session is checked once; expiry, sign-out elsewhere and 401/403 are never handled

Status: fixed
Severity: high
Type: security
Area: Admin shell auth guard; fetch helpers; API admin middleware; logout
Files: artifacts/store/src/pages/admin/AdminLayout.tsx:149-176, artifacts/store/src/pages/admin/AdminLayout.tsx:184-222, artifacts/store/src/lib/admin-fetch.ts:3-21, artifacts/api-server/src/lib/supabase.ts:26-36, artifacts/api-server/src/middlewares/requireAdmin.ts:13-17, artifacts/api-server/src/routes/auth.ts:153-155

## Problem
`AdminLayout` resolves the user and role once on mount and never subscribes to
`onAuthStateChange`. `adminFetch` sends `Bearer ` with an empty token when there is no session and
never reacts to 401/403. The API's `requireAdmin` answers a missing/expired token with 403
"Forbidden" (not 401), so the client cannot tell "session gone" from "not allowed". Logout aborts
if the no-op `/auth/signout` call fails.

## Evidence
- `AdminLayout.tsx:149-176` — `useEffect(() => { … check(); }, [])`; no auth listener (the
  storefront components do subscribe, e.g. `components/storefront/Header.tsx:62`).
- `AdminLayout.tsx:162-172` — a failed `users` role query is treated the same as "not admin" and
  shows the sign-in screen; a signed-in customer sees "Sign in with your admin phone number"
  (`en.ts` `Admin.Layout.signInDescription`) and can only sign in again → reload → same screen.
- `admin-fetch.ts:10` — `Authorization: \`Bearer ${session?.access_token ?? ""}\``; `:16-20` —
  no 401/403 branch; `res.json()` on a non-JSON body (proxy HTML 502) throws a raw `SyntaxError`
  whose message is then shown by callers (e.g. `BannersPage.tsx:77`).
- `lib/supabase.ts:27-34` + `requireAdmin.ts:14-16` — no token / invalid token / non-admin all →
  `403 { error: "Forbidden" }`; `requireStaffOrAdmin.ts:29-37` returns 401 for the same case — two
  conventions.
- `AdminLayout.tsx:217-222` — `await fetch(apiUrl("/auth/signout"))` is not in a `try`; if it
  throws (API down), `supabase.auth.signOut()` never runs and the user stays signed in with no
  feedback. `auth.ts:153-155` — the endpoint does nothing (`res.json({ success: true })`).
- Role is resolved client-side from `users.role`; a demoted user keeps the full admin UI until reload
  (server routes still enforce, so this is UI exposure, not data access).

## Impact
After the refresh token expires or the owner signs out in another tab, the admin keeps working in
a UI where every write silently fails (see SHL-004) or lists show empty. A failed API makes logout
impossible on a shared shop computer.

## Fix
In `AdminLayout`, subscribe to `supabase.auth.onAuthStateChange` and reset to the sign-in screen on
`SIGNED_OUT`; distinguish "query failed" (show retry) from "not staff" (show "signed in as a
customer — switch account"). In `adminFetch`, skip the header when there is no token and, on 401,
trigger sign-out/redirect. Make `requireAdmin` return 401 for missing/invalid tokens like
`requireStaffOrAdmin`. In `handleSignOut`, call `supabase.auth.signOut()` first in a `try/finally`
and drop or ignore the no-op `/auth/signout` call.

## Acceptance
- Signing out in tab A switches tab B's admin to the sign-in screen without reload.
- `GET /admin/coupons` without a token returns 401; with a customer token returns 403.
- With the API unreachable, Sign Out still clears the Supabase session and redirects.

## Resolution
- `artifacts/store/src/pages/admin/AdminLayout.tsx`: subscribed to `supabase.auth.onAuthStateChange` (kept stable across locale changes via `tRef`) and `ADMIN_UNAUTHORIZED_EVENT`, separated `"unauthenticated"` / `"not_staff"` (signed-in customer with Sign Out) / `"error"` (failed role query with Retry), and made `handleSignOut` clear the Supabase session and reset local UI state in `try/finally` without depending on `/auth/signout`.
- `artifacts/store/src/lib/admin-fetch.ts`: omits `Authorization` header when no session token exists, triggers `signOut` + `ADMIN_UNAUTHORIZED_EVENT` once per concurrent 401 batch inside `signOutInFlight`, and throws structured `AdminApiError` in `adminJson` (preventing raw `SyntaxError` on HTML 502 responses).
- `artifacts/api-server/src/middlewares/requireAdmin.ts`: returns 401 on missing/invalid tokens (matching `requireStaffOrAdmin`), 403 for non-admin or missing `users` row (`PGRST116`), and 500 on auth-service errors (`status >= 500`, `status === 0`, `status === undefined`, `AuthRetryableFetchError`) or non-`PGRST116` profile DB query errors.
- Commits: `3fa28b1`, `245e058`, `7e0b7f6`, `dda20b7`
- Tests: `artifacts/store/src/__tests__/admin-session-expiry.test.ts` (4 tests), `artifacts/store/src/__tests__/admin-fetch.test.ts` (3 tests), and `artifacts/api-server/tests/auth-middleware.test.ts` (10 `requireAdmin` tests covering 401, 403, 500, and valid admin).
