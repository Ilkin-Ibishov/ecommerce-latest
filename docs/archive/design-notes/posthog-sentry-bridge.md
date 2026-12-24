# Design note: PostHog-Sentry error bridge, `/ingest` proxy, and admin replay masking

Connects Sentry error reporting and PostHog analytics in both directions while routing browser PostHog traffic through a same-origin Cloudflare Worker `/ingest/*` proxy and masking all text and inputs on `/admin` and `/platform` replays.

Status: **Approved by owner in chat (2026-12-24) — implementing on `feat/posthog-sentry-bridge`.**

## 1. Context & relation to earlier decisions

- **Sentry (`#133`, `#455`)** remains the single source of truth for exceptions, stack traces, source maps, and alerts (`artifacts/store/src/lib/sentry.ts`, `artifacts/api-server/src/lib/observability.ts`).
- **PostHog (`docs/archive/design-notes/posthog.md`, 2026-12-23)** added `posthog-js` and `posthog-node` on `main`, initially with direct EU Cloud ingest (`https://eu.i.posthog.com` in CSP) and unmasked non-password inputs (`maskAllInputs: false`).
- **Owner decisions (2026-12-24):**
  1. **Keep PostHog exception autocapture off (`capture_exceptions: false`)** so dashboard toggles never bypass Sentry's PII scrubbing or chunk-reload suppression; connect Sentry and PostHog via a lightweight, PII-free two-way bridge instead.
  2. **Route browser PostHog traffic through a same-origin Cloudflare Worker proxy (`/ingest/*`)** so ad-blockers do not drop events/replays and CSP stays `'self'` without external PostHog script/connect origins.
  3. **Supersede the 2026-12-23 replay visibility rule:** keep Session Replay enabled across all surfaces, mask all inputs everywhere (`maskAllInputs: true`), and mask **all text and inputs** on `/admin` (including the till) and `/platform`.
  4. **Complete the remaining P1.3 events & taxonomy doc:** add PII-free `otp_requested` / `otp_failed` on auth OTP routes, `admin_counter_sale_completed` in `useCounterSale.ts`, and `docs/knowledgebase/analytics-events.md`.

## 2. Behavior in the ordinary flow & decision intersections

### 2.1 Same-origin `/ingest/*` reverse proxy & `'self'` CSP

- **Ordinary flow:** `wrangler.jsonc` adds `"/ingest/*"` to `assets.run_worker_first`. `cloudflare/posthog-proxy.ts` (invoked from `cloudflare/worker.ts`) forwards `/ingest/static/*` and `/ingest/array/*` to `https://eu-assets.i.posthog.com` and all other `/ingest/*` paths to `https://eu.i.posthog.com`, stripping `cookie` and `authorization` request headers (and `set-cookie` response headers) so same-origin platform/auth cookies never leave Satio. Local `vite.config.ts` mirrors `/ingest` in `server.proxy`.
- **Host resolution (`resolvePostHogBrowserHost`):** defaults browser `api_host` to `"/ingest"` with `ui_host: "https://eu.posthog.com"` (so `get_session_replay_url` points to the PostHog EU UI, not `/ingest`). Standard EU URL `https://eu.i.posthog.com` in `VITE_POSTHOG_HOST` normalizes to `"/ingest"` unless `VITE_POSTHOG_DIRECT="1"`, so existing Cloudflare build variables switch to the proxy on deploy without manual env edits.
- **CSP intersection:** `https://eu.i.posthog.com` and `https://eu-assets.i.posthog.com` are removed from `script-src` and `connect-src` in both `cloudflare/worker.ts` and `artifacts/store/public/_headers`.
- **Trade-off:** `/ingest/*` requests invoke the Worker (Cloudflare Free gives 100k Worker requests/day; static assets stay free). Pilot traffic is well below this cap, and setting `VITE_POSTHOG_DIRECT="1"` (plus restoring CSP if ever needed) provides an escape hatch.

### 2.2 Two-way Sentry ↔ PostHog bridge (zero PII, zero stack traces in PostHog)

- **Hard guard:** `capture_exceptions: false` is passed explicitly in `posthog.ts` (`ph.init`) and `render-landing.ts` (`posthogSnippet`).
- **Frontend (`sentry.ts` `beforeSend` ↔ `posthog.ts`):**
  - Runs *after* `isNoiseDuringChunkReload(event)` and PII scrubbing, so suppressed stale-chunk reloads never reach PostHog.
  - `getPostHogSentryContext()` returns `{ distinctId, replayUrl }` from `get_distinct_id()` and `get_session_replay_url({ withTimestamp: true })`.
  - Sentry receives `tags.posthog_distinct_id` and `contexts.posthog = { distinct_id, replay_url }` (plus `tags.posthog_replay_url` when `<= 200` chars, respecting Sentry's tag limit).
  - PostHog receives `captureEvent("client_error", { sentry_event_id: event.event_id, error_name, route })` — no error message, stack trace, or user input.
- **API 5xx correlation:**
  - `artifacts/store/src/lib/api-client.ts` emits `captureEvent("api_5xx", { status: res.status, route, ...(requestId ? { request_id: requestId } : {}) })` with origin and query string stripped.
  - `artifacts/api-server/src/lib/observability.ts` (`reportRequestError`) emits `captureServerEvent` with `event: "server_error"` and non-PII `{ request_id, route, error_code, status_code }`.

### 2.3 Surface-aware Session Replay masking

- `posthog.ts` sets `document.documentElement.dataset.phSurface = surface` synchronously before `ph.init` and on every `capturePageview(pathname)`.
- `session_recording` configures `maskAllInputs: true` and `maskTextSelector: '[data-ph-surface="admin"] *, [data-ph-surface="platform"] *'`. Storefront and landing (`maskAllInputs: true` in `render-landing.ts`) keep product/UI copy readable while masking every shopper input; navigating into `/admin` or `/platform` masks all DOM text (costs, debts, customer lists, till totals) immediately without restarting the SDK.

### 2.4 Remaining P1.3 events & event catalog

- `artifacts/api-server/src/routes/auth.ts`: emits `otp_requested` on successful WhatsApp OTP dispatch and `otp_failed` (`stage: "request" | "verify"`, `reason`) on rate-limit, messaging failure, or invalid/expired code, using `distinctId: "store:<storeId>"` — never phone numbers or OTP codes.
- `artifacts/store/src/components/admin/counter/useCounterSale.ts`: emits `admin_counter_sale_completed` (`status`, `payment_count`, `line_count`) when a counter sale posts or is held for approval.
- `docs/knowledgebase/analytics-events.md`: documents the complete frontend + server event taxonomy, PII rules, and Sentry correlation fields.
