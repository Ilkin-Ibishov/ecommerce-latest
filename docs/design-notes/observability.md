# Observability: Sentry and structured logging (epic #133)

Status: implemented in the same PR (Ilkin delegated design approval, 2026-12-08).

## Decisions
- **Free only.** Sentry free tier. With no `SENTRY_DSN` (api) or `VITE_SENTRY_DSN` (store) nothing initialises and capture calls are no-ops.
- **API:** `src/instrument.ts` (imported first) inits `@sentry/node`; `lib/observability.ts#reportError` tags `request_id`, `store_id`, `route`, user id only. `errorHandler` reports unhandled errors. `beforeSend` strips cookies, headers, body, query.
- **Correlation:** the pino request id (`X-Request-Id`, inbound if sane, else uuid, echoed in the response) is the Sentry tag `request_id`. Trade-off: not a native Sentry trace id, because auto-instrumentation needs `node --import` and does not fit a bundled esbuild build. Searching one id finds both log lines and the Sentry event.
- **Logs:** pino-http lines carry `req.id`, `store_id`, `route`, `responseTime`. Phone/code fields are redacted. Business steps are logged with `event`: `otp_request`, `otp_verify`, `order_created`, `store_purged`, `purge_due_run`, and `audit` (every `writeAudit` call: order status, stock adjust, ...). Ids only, never the details payload.
- **Bundle:** `@opentelemetry/*` removed from esbuild externals so Sentry resolves at runtime (pnpm strict layout). Span recording is off (warning at start, harmless); error capture works.
- **Store:** `lib/sentry.ts` loads `@sentry/react` by dynamic import only when a DSN exists. Tag `store_id`, no user data. React 19 root error hooks report to Sentry. Source maps upload via `@sentry/vite-plugin` only when `SENTRY_AUTH_TOKEN` is set at build.

## Env
API (Railway): `SENTRY_DSN`, optional `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`, `SENTRY_TRACES_SAMPLE_RATE`.
Store (Vercel build): `VITE_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `VITE_SENTRY_RELEASE`.

## Not done
Native trace ids, DB stock-movement lines (covered via `audit` for admin adjustments), admin log viewer, PostHog (phase 2).
