# Store isolation audit, 2026-12-08 (issue #229)

Method: manual read of the API middlewares, auth/OTP, signup, storage and platform routes, plus read-only catalog
queries on the hosted test DB. Not done by the implementers of #169.

## Verdict
The database boundary holds. API: one P1 (fixed in PR #235), one P2 bug (fixed), two P2 findings open.

## Findings
| # | Severity | Finding | State |
|---|----------|---------|-------|
| #234 | P1 | Admin could make the service role delete another store's storage object via a stored URL (logo_url, product image url) | PR #235 |
| #237 | P2 | `/bootstrap/admin` created the admin in the first store, not the request store | PR #235 |
| #238 | P2 | Signup OTP has no atomic per-phone limit (WhatsApp cost abuse) | open |
| #239 | P2 | Two store resolvers disagree (legacy hosts, Origin vs X-Store-Host); trust-proxy hops unverified | open |

## Checked and sound (test DB, 2026-12-08)
- Every table with `store_id` has a RESTRICTIVE `store_isolation` policy; the 5 platform tables (stores, store_domains,
  store_signups, store_counters, messaging_credentials) allow service_role only.
- SECURITY DEFINER functions executable by anon/authenticated: only `current_store_id`, `is_admin`, `is_store_admin`.
- Storage: RESTRICTIVE per-store prefix policies on insert/update/delete; both buckets are public-read by design.
- Unique indexes are per parent row or per store; no global slug/code uniqueness left (except stores.slug, hostnames, signup phone).
- Only view readable by anon is `product_variant_public_availability` (security_invoker).
- Admin guards (requireAdmin, requireStaffOrAdmin, requireUser) look the user up inside the request store, so a token from
  another store gets 403. Dev OTP bypass refuses to boot in production; `isProductionRuntime` counts Railway markers.
- Every `/api/platform` route has requireSuperAdmin, requireServiceCredential or the store credential check.

## Not verified
- Live exploit attempts against two real stores (no second store with data; no write access used).
- `api-integration` tests (need CI). Edge cases of Realtime subscriptions. Control-plane DB policies.
- Remaining `getAdminSupabase()` call sites in lib/notifications, whatsapp, messaging-credentials, seo, store-by-host
  were read: each filters by an explicit store_id.
