# Analytics events & Sentry-PostHog correlation

Product analytics (`posthog-js` + `posthog-node`, EU Cloud) and error tracking (`@sentry/react` + `@sentry/node`) stay separate by role and connect through shared IDs.

## Guardrails

- **Transport:** Browser traffic goes through same-origin `/ingest/*` (`cloudflare/posthog-proxy.ts`, `wrangler.jsonc`), stripping `cookie`, `authorization`, and client IP headers so CSP stays `'self'` and ad-blockers do not drop events. `ui_host` is `https://eu.posthog.com`.
- **No exception autocapture in PostHog:** `capture_exceptions: false` is pinned in `artifacts/store/src/lib/posthog.ts` and `render-landing.ts`. Sentry owns stack traces, source maps, and alerts.
- **Strict PII rule:** Identify only by opaque user UUID (`user.id`). Never send phone numbers, emails, OTP codes, customer names, addresses, or error messages.
- **Session Replay masking:** `maskAllInputs: true` on every surface; `maskTextSelector: '[data-ph-surface="admin"] *, [data-ph-surface="platform"] *'` masks all DOM text and inputs on `/admin` (including the till) and `/platform`.

## Two-way Sentry ↔ PostHog bridge

- **Sentry → PostHog:** `sentry.ts` `beforeSend` tags Sentry events with `posthog_distinct_id`, `posthog_replay_url` (timestamped), and `contexts.posthog`.
- **PostHog → Sentry & Pino:**
  - `client_error` (browser `sentry.ts`, after chunk-reload suppression): `sentry_event_id`, `error_name`, `route`, `store_id`.
  - `api_5xx` (browser `api-client.ts`): `status`, `route`, `request_id`, `store_id`.
  - `server_error` (API `observability.ts` `reportRequestError`): `request_id`, `route`, `error_code`, `status_code`, `store_id`.

## Event taxonomy

Every frontend event carries `surface` (`landing` | `storefront` | `admin` | `platform`), `locale`, and `store_id` (on `storefront`/`admin`).

| Event | Source | Properties |
|---|---|---|
| `$pageview` | `App.tsx` | `$current_url` (query stripped) |
| `landing_cta_clicked` / `landing_plan_clicked` | `render-landing.ts` | `location`, `plan_id`, `action`, `locale` |
| `landing_signup_otp_requested` / `landing_signup_completed` | `render-landing.ts` | `status`, `locale` |
| `product_viewed` | `ProductPage.tsx` | `product_id`, `slug`, `price` |
| `cart_item_added` | `lib/cart/context.tsx` | `product_id`, `quantity`, `price` |
| `checkout_started` / `order_placed` | `CheckoutPage.tsx` | `item_count`, `subtotal` / `order_id`, `total_amount`, `delivery_type` |
| `admin_counter_sale_completed` | `useCounterSale.ts` | `status`, `payment_count`, `line_count` |
| `store_signed_up` | `routes/public-signup.ts` | `store_id`, `status` |
| `otp_requested` / `otp_failed` | `routes/auth.ts` | `store_id`, `stage` (`request` \| `verify`), `reason` |
| `order_created` / `order_status_changed` | `routes/orders.ts`, `admin/orders.ts` | `store_id`, `channel`, `delivery_type`, `item_count`, `total_amount`, `from_status`, `to_status` |
| `counter_sale_completed` | `routes/admin/counter-sales.ts` | `store_id`, `payment_method`, `item_count`, `total_amount` |
| `product_created` | `routes/admin/products-create.ts` | `store_id`, `has_variants`, `track_stock` |
| `plan_invoice_paid` | `routes/platform/plan-invoices.ts` | `store_id`, `plan_id`, `amount` |
