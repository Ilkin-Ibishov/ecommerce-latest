# Design note: PostHog product analytics, session replay, and feature flags

Adds PostHog across all Satio surfaces — static platform landing (`satio.website`), buyer storefronts (`*.satio.website` and custom domains), store admin (`/admin/*`), platform console (`/platform/*`), and the Express API server (`artifacts/api-server`) — while keeping Sentry as the error-tracking and structured-log system.

Status: **Draft — awaiting owner review before implementation.**

## 1. Context

Satio already has error and trace observability via Sentry (`artifacts/store/src/lib/sentry.ts`, `artifacts/api-server/src/instrument.ts`) and structured Pino logs (`artifacts/api-server/src/lib/logger.ts`), all disabled cleanly when `SENTRY_DSN` is unset. What is missing is product visibility across the full multi-tenant lifecycle:

- **Platform acquisition & activation:** landing page visits (`satio.website`), plan interest, OTP sign-up drop-offs, and 14-day trial activation.
- **Merchant workflow & UX:** how pilot sellers use catalog, inventory, counter/POS, and order screens, plus session replays to spot friction quickly.
- **Buyer storefront funnels:** product views, add-to-cart, checkout, and completed orders per store.
- **Gradual rollouts:** a clean feature-flag hook for v1.1 pilot features without per-feature env vars.

## 2. Decisions

### 2.1 EU Cloud ingest & zero-config no-op

- **Region:** PostHog EU Cloud (`https://eu.i.posthog.com`, assets `https://eu-assets.i.posthog.com`) to match Supabase Frankfurt (`satio-test`, `satio-prod`). Overridable via `VITE_POSTHOG_HOST` and `POSTHOG_HOST`.
- **No-op when unset:** Mirrors Sentry. Without `VITE_POSTHOG_KEY` (frontend) or `POSTHOG_API_KEY` (backend), PostHog does not initialize, `posthog-js` is never dynamically imported, and every helper call is a safe no-op. Local dev, unit tests, and CI require no PostHog account or network access.
- **Environment separation:** Use separate PostHog projects (or separate keys) for Test (`test.satio.website` / `ecommerce-test`) and Production (`satio.website` / prod API) so test traffic never pollutes production funnels.

### 2.2 Direct ingest + CSP first (defer reverse proxy)

- Start with direct browser ingest to `https://eu.i.posthog.com` and `https://eu-assets.i.posthog.com`, updating the CSP in **both** `artifacts/store/public/_headers` and `cloudflare/worker.ts` (`SECURITY_HEADERS`):
  - `script-src`: add `https://eu-assets.i.posthog.com`
  - `connect-src`: add `https://eu.i.posthog.com https://eu-assets.i.posthog.com`
- **Trade-off vs. reverse proxy:** Unlike Sentry envelopes (tiny, rare, proxied via `/api/sentry-tunnel`), PostHog session replay sends frequent compressed DOM snapshots. Proxying replay through Railway API adds unnecessary bandwidth/latency on the API server, and proxying through `cloudflare/worker.ts` would add Worker invocations outside the current `run_worker_first` static-asset fast path. Because `VITE_POSTHOG_HOST` is configurable, adding a dedicated Cloudflare proxy route later is a config-only change if ad-blocker loss becomes significant. Critical business events (sign-ups, orders, counter sales, plan payments) are captured server-side via `posthog-node`, so ad-blockers cannot drop them.

### 2.3 Multi-tenant scoping & identity hygiene

- **Super-properties on every frontend event:**
  - `surface`: `"landing"` | `"storefront"` | `"admin"` | `"platform"`
  - `store_id`: active store UUID from `getStoreId()` (`artifacts/store/src/lib/store-context.ts`) on `storefront` and `admin` surfaces (omitted on `landing` and `platform`)
  - `locale`: active UI locale (`az` | `ru` | `en`)
- **Identity & person profiles:**
  - Configure `person_profiles: "identified_only"` so anonymous storefront visitors do not inflate PostHog person counts (keeping well inside the free tier) while still supporting full funnels and session replays.
  - Call `identifyPostHogUser(userId, { role, surface, store_id })` alongside `setSentryUser(userId)` in `artifacts/store/src/pages/admin/admin-layout/useAdminSession.ts` and `artifacts/store/src/lib/platform/context.tsx`. Call `resetPostHogUser()` on sign-out.
  - **Strict PII rule:** Only opaque Supabase user UUIDs (`user.id`) are passed as `distinct_id`. Never send phone numbers, emails, customer names, delivery addresses, OTP codes, or store secrets to PostHog.

### 2.4 Session Replay & PII masking

- Enabled by default when `VITE_POSTHOG_KEY` is set (toggleable via `VITE_POSTHOG_REPLAY="0"`):
  - `session_recording: { maskAllInputs: true, maskTextSelector: "[data-ph-mask], .ph-no-capture", recordCrossOriginIframes: false }`
  - `disable_session_recording` controlled by `VITE_POSTHOG_REPLAY === "0"`
  - `capture_pageview: false` (manual `$pageview` on `wouter` navigation so SPA paths are recorded cleanly without query-string tokens)
  - `capture_pageleave: true`
  - Canvas recording off (avoids overhead on barcode scanner / MapLibre canvas).
- Add `ph-no-capture` / `data-ph-mask` on sensitive non-input displays (customer phone numbers, delivery addresses, WhatsApp credential settings, OTP feedback) so PII never appears in replays.
- **Quota control:** PostHog free tier includes 1M events/month and 5,000 session recordings/month. Start at 100% during pilot; once storefront volume grows, adjust storefront sampling in the PostHog dashboard (e.g. 100% on `surface = admin`, 20% on `surface = storefront`) with zero code changes.

### 2.5 Dependency pinning (`minimumReleaseAge: 1440`)

- Install `posthog-js` in `artifacts/store` and `posthog-node` in `artifacts/api-server`, pinned to versions published at least 24 hours before install so `pnpm-workspace.yaml`'s `minimumReleaseAge: 1440` guard is respected without modification.
- `posthog-js` is loaded via dynamic `import("posthog-js")` inside `initPostHog()` (called from `artifacts/store/src/main.tsx` beside `initSentry()`), so first paint is never blocked and builds without `VITE_POSTHOG_KEY` pay 0 KB.

## 3. Coverage by surface

### 3.1 Static platform landing (`satio.website`)

- `artifacts/store/scripts/build-landing.ts` reads `VITE_POSTHOG_KEY` and `VITE_POSTHOG_HOST` (default `https://eu.i.posthog.com`) and passes optional `posthogKey` / `posthogHost` into `renderLanding` (`artifacts/store/src/lib/landing/render-landing.ts`).
- When `posthogKey` is non-empty, `renderLanding` injects the lightweight async PostHog snippet (with `maskAllInputs: true`, `person_profiles: "identified_only"`) and registers `surface: "landing"`, `locale`.
- Landing funnel events fired from `SIGNUP_JS` and CTA/plan clicks (no phone or OTP values):
  - `landing_cta_clicked` (`location`, `locale`)
  - `landing_plan_clicked` (`plan_id`, `action`: `"trial"` | `"quote"`, `locale`)
  - `landing_signup_otp_requested` (`locale`)
  - `landing_signup_completed` (`status`: `"active"` | `"pending"`, `locale`)

### 3.2 Storefront & Admin SPA (`artifacts/store`)

- New module `artifacts/store/src/lib/posthog.ts` (≤ 200 lines):
  - `initPostHog()`, `capturePageview(pathname)`, `captureEvent(name, props)`, `identifyPostHogUser(userId, props)`, `resetPostHogUser()`, `syncPostHogStore(storeId)`, `getFeatureFlag(key)`.
  - Queues early `identify` / `store` updates until the dynamic import finishes, mirroring `sentry.ts`.
  - Strips query strings from `$current_url` before sending.
- `<PostHogPageview />` in `artifacts/store/src/App.tsx` (beside `<ScrollToTop />`): detects `surface` from pathname (`/platform` → `platform`, `/admin` → `admin`, else `storefront`), syncs `getStoreId()`, and captures `$pageview`.
- `StoreHostGate.tsx` calls `syncPostHogStore(body.id)` when `applyStorePayload` resolves a store host.
- High-signal frontend events:
  - Storefront: `product_viewed`, `cart_item_added`, `checkout_started`, `order_placed`.
  - Admin: `admin_product_saved`, `admin_counter_sale_completed` (UI action timing / flow completion).

### 3.3 Express API server (`artifacts/api-server`)

- New config getters in `artifacts/api-server/src/lib/config.ts`:
  - `posthogApiKey` (`POSTHOG_API_KEY`)
  - `posthogHost` (`POSTHOG_HOST`, default `"https://eu.i.posthog.com"`)
- New module `artifacts/api-server/src/lib/posthog.ts` (≤ 120 lines):
  - Lazy `PostHog` client from `posthog-node` (no-op when `config.posthogApiKey` is empty).
  - `captureServerEvent({ distinctId, event, storeId, properties })` — fire-and-forget, catches and ignores transport errors so analytics never breaks an API request.
  - `isServerFeatureEnabled(flag, distinctId)` — returns `false` when PostHog is disabled.
  - `flushPostHog(timeoutMs = 2000)` — wired into `artifacts/api-server/src/index.ts` alongside `flushSentry` on `SIGTERM`, `SIGINT`, and `uncaughtException`.
- Authoritative server-side events:
  - `store_signed_up` (`routes/public-signup.ts`): `store_id`, `status`
  - `order_created` (`routes/orders.ts`): `store_id`, `channel`, `delivery_type`, `item_count`, `total_amount`
  - `order_status_changed` (`routes/admin/orders.ts`): `store_id`, `from_status`, `to_status`
  - `counter_sale_completed` (`routes/admin/counter-sales.ts`): `store_id`, `payment_method`, `item_count`, `total_amount`
  - `product_created` (`routes/admin/products.ts`): `store_id`, `has_variants`, `track_stock`
  - `plan_invoice_paid` (`routes/platform/plan-invoices.ts`): `store_id`, `plan_id`, `amount`

## 4. Files to create / modify

| Area | File | Change |
| --- | --- | --- |
| Frontend SDK | `artifacts/store/src/lib/posthog.ts` | New (≤ 200 lines): lazy `posthog-js` wrapper, PII-safe config, flags |
| Frontend bootstrap | `artifacts/store/src/main.tsx`, `App.tsx`, `StoreHostGate.tsx` | Init, `<PostHogPageview />`, store-id sync |
| Frontend auth | `artifacts/store/src/pages/admin/admin-layout/useAdminSession.ts`, `artifacts/store/src/lib/platform/context.tsx` | `identifyPostHogUser` / `resetPostHogUser` alongside `setSentryUser` |
| Static landing | `artifacts/store/scripts/build-landing.ts`, `artifacts/store/src/lib/landing/render-landing.ts` | Optional PostHog snippet + landing funnel events |
| CSP headers | `artifacts/store/public/_headers`, `cloudflare/worker.ts` | Allow `eu.i.posthog.com` and `eu-assets.i.posthog.com` |
| Backend SDK | `artifacts/api-server/src/lib/config.ts`, `lib/posthog.ts`, `index.ts` | Config getters, `posthog-node` wrapper, shutdown flush |
| Backend events | `routes/public-signup.ts`, `routes/orders.ts`, `routes/admin/orders.ts`, `routes/admin/counter-sales.ts`, `routes/admin/products.ts`, `routes/platform/plan-invoices.ts` | Fire-and-forget authoritative events |
| Tests | `artifacts/store/src/__tests__/posthog.test.ts`, `artifacts/api-server/tests/unit/posthog.test.ts` | No-op without key, super-properties, PII stripping, landing snippet gate, server flush/capture |

## 5. Implementation sequence (after approval)

1. **Commit 1:** CSP updates (`_headers`, `cloudflare/worker.ts`) + frontend `posthog-js` wrapper (`lib/posthog.ts`), init, pageview tracker, store/auth sync, and unit tests.
2. **Commit 2:** Static landing PostHog snippet & funnel events (`build-landing.ts`, `render-landing.ts`) + storefront/admin UI events & PII `ph-no-capture` masks.
3. **Commit 3:** Backend `posthog-node` wrapper (`lib/posthog.ts`, `config.ts`, `index.ts` shutdown flush), authoritative route events, and unit tests.
4. **Verification:** `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants`, `pnpm run docs:index`, `pnpm run docs:size`.

## 6. Open items for owner sign-off

1. Confirm EU Cloud (`https://eu.i.posthog.com`) and direct ingest + CSP (deferring Cloudflare reverse proxy unless ad-blocker drop rates warrant it).
2. Confirm `person_profiles: "identified_only"` (anonymous storefront shoppers still get funnels + replays, only signed-in admin/platform users create PostHog person profiles using opaque UUIDs).
3. Confirm the initial server + frontend event list above.
