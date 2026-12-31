# Analytics events & Sentry-PostHog correlation

Product analytics (`posthog-js` + `posthog-node`, EU Cloud) and error tracking (`@sentry/react` + `@sentry/node`) stay separate by role and connect via shared IDs.

## Guardrails

- **Transport:** Browser traffic proxies via same-origin `/ingest/*` (`cloudflare/posthog-proxy.ts`, `wrangler.jsonc`), stripping `cookie`, `authorization`, and client IP headers so CSP stays `'self'` and ad-blockers do not drop events (`ui_host`: `https://eu.posthog.com`).
- **No PostHog exception autocapture:** `capture_exceptions: false` is pinned in `posthog.ts` and `render-landing.ts`. Sentry owns stack traces, source maps, and alerts.
- **PII rule:** Identify only by user UUID (`user.id`). Never send phone numbers, emails, OTP codes, names, addresses, or error text.
- **Replay masking:** `maskAllInputs: true` everywhere; `maskTextSelector: '[data-ph-surface="admin"] *, [data-ph-surface="platform"] *'` masks all DOM text on `/admin` (including till) and `/platform`.

## Sentry ↔ PostHog bridge

- **Sentry → PostHog:** `sentry.ts` `beforeSend` tags Sentry events with `posthog_distinct_id`, active `posthog_replay_url` (timestamped), and `contexts.posthog`.
- **PostHog → Sentry & Pino:**
  - `client_error` (`sentry.ts`, post-chunk-reload filter): `sentry_event_id`, `error_name`, `route`, `store_id`.
  - `api_5xx` (`api-client.ts`): `status`, `route`, `request_id`, `store_id`.
  - `server_error` (`observability.ts`): `request_id`, `route`, `error_code`, `status_code`, `store_id`.

## Event taxonomy

Frontend events carry `surface` (`landing` | `storefront` | `admin` | `platform`), `locale`, and `store_id` (`storefront`/`admin`).

| Event | Source | Properties |
|---|---|---|
| `$pageview` | `PostHogPageview.tsx` | `$current_url` (query stripped) |
| `landing_cta_clicked` / `landing_plan_clicked` | `render-landing.ts` | `location`, `plan_id`, `action`, `locale` |
| `landing_signup_otp_requested` / `landing_signup_completed` | `render-landing.ts` | `status`, `locale` |
| `product_viewed` / `cart_item_added` | `ProductPage.tsx`, `cart/context.tsx` | `product_id`, `slug`, `quantity`, `price` |
| `checkout_started` / `order_placed` | `CheckoutPage.tsx` | `item_count`, `subtotal` / `order_id`, `total_amount`, `delivery_type` |
| `admin_counter_sale_completed` | `useCounterSale.ts` | `status`, `payment_count`, `line_count` |
| `store_signed_up` / `plan_invoice_paid` | `public-signup.ts`, `plan-invoices.ts` | `store_id`, `status` / `plan_id`, `amount` |
| `otp_requested` / `otp_failed` | `routes/auth.ts` | `store_id`, `stage` (`request` \| `verify`), `reason` |
| `order_created` / `order_status_changed` | `orders.ts`, `admin/orders-status-effects.ts` | `store_id`, `channel`, `delivery_type`, `item_count`, `total_amount`, `from_status`, `to_status` |
| `counter_sale_completed` / `product_created` | `counter-sales.ts`, `products-create.ts` | `store_id`, `payment_method`, `item_count`, `total_amount` / `has_variants`, `track_stock` |
