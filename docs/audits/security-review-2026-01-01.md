# Security review — ecommerce multi-tenant (2026-01-01)

Focus: logic flaws, API security, cryptography & secrets, infrastructure & configuration (including weakened TLS / missing post-quantum). Only validated **MEDIUM / HIGH / CRITICAL** findings are listed. Secret values are never included.

## Findings

### 1. HIGH — Coupon `scope` / `scope_ids` never enforced at checkout

| Field | Detail |
| --- | --- |
| **Severity** | HIGH |
| **Location** | `artifacts/api-server/src/services/order-quote.ts` (coupon block ~162–190); `artifacts/api-server/src/routes/coupons.ts` (`POST /coupons/validate`); `public.place_order*` RPCs (e.g. `supabase/migrations/20261219140200_place_order_address.sql`) |
| **Title** | Category/product-scoped coupons apply to the entire cart |

**Description.** The `coupons` table defines `scope ∈ {global, category, product}` and `scope_ids` (`coupons_scope_check`). Admin create/update (`POST`/`PATCH /admin/coupons`) and OpenAPI accept these fields; category-delete migrations rewrite `scope_ids`. Checkout pricing (`quoteOrder`), public validate, and `place_order` only check `is_active`, expiry (and usage caps in the RPC). They never restrict the discount base to matching products/categories.

**Impact.** A merchant-intended “50% off category X / product Y” coupon becomes a store-wide discount. Attackers (or ordinary shoppers who receive the code) can discount arbitrary carts, causing direct revenue loss and coupon-budget exhaustion.

**Attack path.**
1. Obtain a non-global coupon code (issued for a category or product, via admin API or any client that sets `scope` / `scope_ids`).
2. `POST /api/orders` (authenticated shopper) with that `coupon_code` and a cart of out-of-scope SKUs; set `displayed_total` to the wrongly discounted goods total.
3. `quoteOrder` applies `calculateDiscount` to the full discountable subtotal and returns `couponId`.
4. `place_order` locks the coupon, checks active/expiry/max uses only, increments `used_count`, and persists the inflated `p_discount` / reduced `p_total`.

**Evidence.**
- Schema: `scope` / `scope_ids` with check constraint (`supabase/migrations/20261130061537_remote_schema.sql`).
- Admin write path stores scope (`artifacts/api-server/src/routes/admin/coupons.ts`).
- `quoteOrder` coupon block ignores `coupon.scope` / `coupon.scope_ids`.
- `place_order` coupon branch has no scope predicates.

**Remediation.** Enforce scope in both the quote path and the placing RPC (defense in depth): for `product`, discount only lines whose `product_id` is in `scope_ids`; for `category`, only lines linked via `product_categories`. Prefer recomputing discount inside `place_order` from locked coupon + line snapshots rather than trusting `p_discount` alone. Reject validate/quote when the cart has no in-scope lines.

**Why exploitable.** The feature is first-class (schema, API, category-delete maintenance) but the only monetary enforcement path never reads scope. No secondary control closes the gap before money is committed.

---

### 2. MEDIUM — Coupon `starts_at` not enforced

| Field | Detail |
| --- | --- |
| **Severity** | MEDIUM |
| **Location** | `artifacts/api-server/src/services/order-quote.ts`; `artifacts/api-server/src/routes/coupons.ts`; `public.place_order*` RPCs |
| **Title** | Scheduled coupons are redeemable before `starts_at` |

**Description.** Coupons support `starts_at` (admin create/update and OpenAPI). Quote and validate check `expires_at` (and activity/usage) but never `starts_at`. `place_order` likewise rejects expired/inactive coupons only.

**Impact.** A future-dated promotion can be redeemed early, draining limited uses (`max_uses` / `max_uses_per_user`) before the campaign window and breaking planned margin.

**Attack path.**
1. Merchant creates an active coupon with `starts_at` in the future (API).
2. Attacker validates/applies the code immediately via `/coupons/validate` or checkout.
3. Order is placed; usage counters increment before the scheduled start.

**Evidence.** Quote path: `notExpired` uses only `expires_at`. RPC: `expires_at <= now()` only; no `starts_at` predicate. Admin handlers persist `starts_at`.

**Remediation.** Treat a coupon as unavailable when `starts_at IS NOT NULL AND starts_at > now()` in validate, `quoteOrder`, and `place_order` (locked row). Align UI copy with the same rule.

**Why exploitable.** Start time is stored as a real control but never consulted on the redeem path; only end time is.

---

### 3. MEDIUM — Production custom-hostname TLS pinned to 1.2 without post-quantum KEX

| Field | Detail |
| --- | --- |
| **Severity** | MEDIUM |
| **Location** | `artifacts/api-server/src/lib/platform/own-domain-cloudflare.ts:43` (`SSL.settings.min_tls_version`) |
| **Title** | Own-domain Cloudflare SSL min TLS 1.2 with no PQ/hybrid key exchange |

**Description.** When provisioning or retrying certificates for merchant own domains (Cloudflare for SaaS custom hostnames), the API always sends `ssl.settings.min_tls_version: "1.2"`. There is no configuration of TLS 1.3-only policy or post-quantum (hybrid) key exchange on this production path. Repo search found no other TLS/SSH/IPsec PQ enablement for this edge.

**Impact.** Customer and admin browsers talking to store custom domains negotiate a TLS floor that does not require post-quantum hybrid KEX. That leaves those sessions exposed to future large-scale harvest-now-decrypt-later risk relative to a PQ-ready posture, and keeps TLS 1.2 acceptable on a sensitive ecommerce surface.

**Attack path.**
1. Platform ensures/retries a custom hostname (admin own-domain flow).
2. Cloudflare issues/serves the hostname with the requested min TLS 1.2.
3. Clients may complete handshakes without PQ hybrid KEX on that production hostname.

**Evidence.** Constant `SSL = { ..., settings: { min_tls_version: "1.2" } }` used by `ensureCustomHostname` / `retryCertificate`. Unit test asserts the same body (`artifacts/api-server/tests/unit/own-domain.test.ts`).

**Remediation.** Raise the production floor (prefer TLS 1.3 where Cloudflare SaaS allows) and enable/document post-quantum hybrid KEX for custom hostnames when the Cloudflare API exposes it; track provider PQ status and remove a bare `1.2` pin on the sensitive path.

**Why exploitable.** This is live production configuration for tenant own domains, not a lab/test-only knob.

---

### 4. MEDIUM — Per-store platform credential stored and compared as plaintext “hash”

| Field | Detail |
| --- | --- |
| **Severity** | MEDIUM |
| **Location** | `artifacts/api-server/src/routes/platform/store-feed.ts` (`verifyStoreCredential`); `artifacts/api-server/src/routes/platform/metrics.ts` (Bearer from `per_store_credential_hash`); `artifacts/api-server/src/routes/platform/lifecycle-create-activate.ts` (persists caller-supplied value); column `control_plane.stores.per_store_credential_hash` |
| **Title** | Dedicated-store credential verifier treats DB “hash” as the shared secret |

**Description.** Shared multi-tenant stores correctly use HMAC derivation (`deriveStoreCredential` / `PLATFORM_SECRET_MASTER`) with placeholder `"shared"`. Dedicated registry stores persist `per_store_credential_hash` from the create payload and later `timingSafeEqual` the Authorization Bearer against that column value; metrics poll sends the same column value as `Authorization: Bearer …`. Despite the `_hash` name and tests describing a “hash/reference,” the runtime authenticator is the stored string itself (no hash-then-compare).

**Impact.** Control-plane DB disclosure, backup leak, or overly broad CP read access yields reusable store credentials: an attacker can call store-feed and authenticate to `/api/store-metrics` as that store (aggregate metrics; notification feed; status), and can impersonate the store to the control plane’s store-credential surfaces.

**Attack path.**
1. Obtain `per_store_credential_hash` for a non-shared store (DB/backup/insider).
2. `GET /api/platform/store-status` or store-feed with `X-Store-Id` + `Authorization: Bearer <stored value>`.
3. Optionally hit the store’s metrics URL the same way the poller does.

**Evidence.** `store-feed.ts` compares Bearer to `per_store_credential_hash` directly; `metrics.ts` uses the column as Bearer for non-shared rows; create path inserts the client-supplied field unchanged.

**Remediation.** Store only a one-way hash (or use the same HMAC-derivation model as shared stores). Verify with hash(Bearer) or recompute HMAC; never echo the verifier secret in outbound poll headers from a recoverable column. Rotate existing dedicated credentials after migration.

**Why exploitable.** Authn uses the persisted column as the secret today; naming does not provide hashing. Shared-store HMAC path shows the intended stronger pattern is already elsewhere in the codebase.

---

## Near-misses (ruled out)

| Candidate | Why not reported |
| --- | --- |
| Stock / coupon usage races on `place_order` | Coupon row `FOR UPDATE` before caps; stock via transactional reserve/decrement RPCs; concurrent last-use fails closed. |
| Client price / quantity manipulation on `POST /orders` | Server `quoteOrder` loads live prices/availability; `displayed_total` / delivery fee must match; RPC trusts API-priced snapshots inside one request. |
| OTP / login / signup rate limits | Per-IP + per-phone limiters, DB `request_otp_code` / `consume_otp_attempt`, IP block gate; prod refuses `DEV_LOGIN_PHONES`. |
| Evolution webhook | Header required, per-instance HMAC, rate limit, small body; master accepted as fallback only with the configured secret (no unauthenticated forge). |
| Cron `expire-due` / `purge-due` / trials | `requireServiceCredential` + constant-time compare; workflows `contents: read` only. |
| Store feed / metrics endpoints | Credential-gated; shared path derives HMAC. |
| CORS | Production whitelist + verified custom origins; credentials gated. |
| Service role in browser | Store client uses anon key only; `serviceKey` resolution unused by Vite client. |
| GitHub workflows | Explicit least-privilege `permissions`; no `pull_request_target` abuse pattern found. |
| `billingGate` / `platformStatus` fail-open | Intentional availability design when CP/plan read fails; not a direct unauthenticated bypass without breaking infrastructure. |
| Dev `/dev/*` OTP helpers | Mounted only when `!config.isProductionRuntime`. |
| Symmetric crypto / password hashing | scrypt for passwords; AES-GCM for messaging tokens — out of scope per instructions. |
| Supabase local `tls.enabled: false` / open `allowed_cidrs` | Local CLI config, not production path. |

## Method notes

Reviewed Express routes under `artifacts/api-server`, SQL `place_order*` / OTP / returns, Cloudflare worker + `wrangler.jsonc`, GitHub workflows, and control-plane credential flows. No live exploitation against production was performed.
