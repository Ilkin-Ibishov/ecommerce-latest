# Security review — Authentication & Authorization (2026-01-01)

Focus: Auth middleware/routes, JWT/session/OTP/password/MFA, IDOR, privilege escalation, store isolation (`X-Store-Host` / `store_id`), service credentials, impersonation, reachable dev routes, and RLS cross-tenant access. Only validated **MEDIUM / HIGH / CRITICAL** findings with complete attack chains are in scope.

## Verdict

**No validated MEDIUM/HIGH/CRITICAL Authentication & Authorization findings with complete end-to-end attack chains were confirmed in this pass.**

Prior non-authz findings (coupon scope/starts_at, own-domain TLS, dedicated `per_store_credential_hash`) remain documented in `docs/audits/security-review-2026-01-01.md` and are out of this focus area.

## Strongest near-misses ruled out

### 1. Dev OTP routes (`/dev/mock-otp`, `/dev/last-otp`)

- **Why considered:** Unauthenticated OTP injection/read would be CRITICAL if reachable in production.
- **Why ruled out:** Mounted only when `!config.isProductionRuntime` (`artifacts/api-server/src/routes/index.ts`). Production runtime also treats hosting markers (Railway/Render/Vercel) as production (`lib/runtime-env.ts`). Hard-coded test phones/`DEV_LOGIN_PHONES` are emptied or refuse boot in production (`lib/otp.ts`).

### 2. Cross-store token reuse via `X-Store-Host`

- **Why considered:** Attacker-controlled host header selects `req.store`.
- **Why ruled out:** `requireUser` / `requireTeam` / `requireAdmin` / `requireCourier` resolve membership/role through `storeDb(req)` (scoped to the host’s store). A user row that exists only in another store yields 403 (`requireUser.ts` cross-store check). Authenticated DB `current_store_id()` is taken from `users.store_id` for the JWT subject, not from `x-store-id` (`20261207230000_t2_service_role_store_header.sql`). Auth accounts are per-store emails (`phoneAuthEmail`).

### 3. Customer → staff → owner escalation

- **Why considered:** Team APIs call `change_team_member` / `set_user_role`.
- **Why ruled out:** OpenAPI/Zod bodies allow only `staff|courier` on create and `customer|staff|courier` on patch (`UpdateUserRoleBody`). DB subset rules (`rbac_assert_team_change`) block non-owners from granting keys they lack; owner role changes are refused (`ST043`/`cannot_demote_admin`); second owner blocked (`ST044`). Role RPCs are not executable by `anon`/`authenticated`.

### 4. Store admin → platform admin

- **Why considered:** Same product surface hosts `/api/platform/*`.
- **Why ruled out:** Platform auth uses the Control Plane Supabase project + `platform_admins` + `control_plane_sessions` (+ MFA when enabled). Store JWTs are not valid control-plane users. No route inserts into `platform_admins` from store credentials.

### 5. Impersonation abuse

- **Why considered:** `POST /platform/impersonation` creates sessions.
- **Why ruled out:** Start/end require `requireSuperAdmin`. `evaluateImpersonation` is not wired into store request middleware; no path was found that turns an impersonation row into a store Bearer session for an attacker. Incomplete feature ≠ exploitable chain.

### 6. Service credential / cron endpoints

- **Why considered:** `requireServiceCredential` guards purge/metrics/trials/domains and can confirm plan invoices.
- **Why ruled out:** Constant-time compare against `PLATFORM_SCHEDULER_SECRET`; empty secret fails closed (`safeCompare` returns false). No default/public secret in code. Compromise of the secret would be credential theft, not an authz bug in the middleware.

### 7. Bootstrap admin takeover

- **Why considered:** `POST /bootstrap/admin` can create the first owner.
- **Why ruled out:** Fail-closed without `BOOTSTRAP_SECRET`; timing-safe compare; disabled once any admin exists; refuses bypass phones. Self-serve activation creates the owner via provisioning from verified signup OTP, not bootstrap.

### 8. Order / profile / address / wishlist / comment IDOR

- **Why considered:** Resource IDs in paths.
- **Why ruled out:** Customer reads filter `user_id` / `req.authUser.id` (orders, profile, wishlist, cart, addresses). Address mutate RPCs take `p_user` from the token. Comments require `customer_can_review`. Courier RPCs enforce assignment (`not_your_delivery`). Store scoping comes from host-bound `storeDb`. Short order ids are still filtered by `user_id`.

### 9. Guest cart merge (`POST /cart/merge`) + weak `session_id`

- **Why considered:** Merge accepts caller-supplied `session_id`; browser ids use `Math.random()` (`store/src/lib/cart/context.tsx`).
- **Why ruled out:** Storefront carts are localStorage-only; there is no public/guest API that inserts `cart_items` with `session_id`. Client RLS policy is `auth.uid() = user_id` only (no guest-session policy), so anon cannot plant guest rows. Merge against empty server guest carts has no theft impact today.

### 10. OTP / password / MFA session issues

- **Why considered:** Password reset via OTP; platform login without MFA; sign-out no-op.
- **Why ruled out:** Staff passwordless OTP is blocked (`password_required`); reset requires possession of the phone OTP (intended). Platform `/platform/auth/login` without MFA only when `mfa_enabled=false` (enrollment path). Client sign-out not revoking refresh tokens is session hygiene / LOW at most without a chained privilege gain. Historical Auth email-precreate takeover was fixed in `20261217100300_s16_find_auth_user_server_created.sql` (requires server `app_metadata.store_id`).

### 11. RLS cross-tenant reads

- **Why considered:** Shared DB + header-based store context for anon.
- **Why ruled out:** Restrictive `store_isolation` on tenant tables; authenticated `current_store_id()` from the user’s own `users.store_id`; private tables (passwords, auth_events, messaging_credentials) revoke client grants. Isolation tests cover admin-of-A vs store-B header spoofing.

### 12. `otp_requests` still GRANTed to anon/authenticated

- **Why considered:** Baseline grants full DML to clients.
- **Why ruled out:** RLS enabled with only a restrictive isolation policy and no client permissive policy → default deny. Defense-in-depth cleanup would still be worthwhile; not a working read path for OTP hashes.
