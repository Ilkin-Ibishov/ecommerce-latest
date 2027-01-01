# Design note: API on Cloudflare Workers (spike #877)

Can `artifacts/api-server` run as a Cloudflare Worker instead of on Railway, and is it worth it? Read from `main`
`a637f14` (2026-12-31). Research only: nothing was built or deployed. Filed under archive because the spike is
closed; move it back to `docs/design-notes/` if the owner picks a migration.

**Recommendation: no, not now.** The API itself can run on Workers with about a week of agent work, but Railway
stays anyway for Evolution WhatsApp, so the move adds a second bill and new failure modes while the issue that
started the spike (the ~13 s first visit) is fixed on Railway by a setting. Revisit on a trigger (end of note).

## 1. What would work as is

- **Express 5:** Workers run Node HTTP servers through `httpServerHandler` from `cloudflare:node`; with a
  compatibility date after 2026-08-04 `nodejs_compat` is on by default. `app.ts` needs no route changes.
- **Node APIs used:** `node:crypto` (21 imports), `node:zlib` `deflateSync` (`lib/pwa-icon-png.ts`), `node:net`
  `isIP` (`lib/pwa-icon-fetch.ts`), `node:dns` promises (`lib/custom-domain.ts`, served over DoH, one subrequest
  per lookup). No `fs`, child processes or worker threads.
- **Supabase:** `@supabase/supabase-js` is fetch based. `getAdminSupabase(scope)` (#905) builds one client per call
  and keeps no socket, so it fits the per-request model.
- **Config:** `lib/config.ts` reads `process.env`, which Workers fill from vars and secrets.
- **Uploads:** `multer.memoryStorage()` (`lib/single-file-upload.ts`) fits the 128 MB isolate; R2 already goes
  through `aws4fetch`.
- **Limits:** paid plan CPU 30 s default (5 min max), 10,000 subrequests; the daily purge call
  (`purge-due.yml`) fits.

## 2. Blockers (each needs code or infrastructure)

| # | Blocker | Where | Fix | Effort |
|---|---|---|---|---|
| B1 | Evolution runs on Railway's private network only (`http://evolution.railway.internal:8080`); a Worker cannot reach it | `lib/evolution-client.ts`, archived `evolution-whatsapp.md` §2 | Expose Evolution publicly behind auth, or a `cloudflared` tunnel + Workers VPC. Railway stays either way | 1 day + new attack surface |
| B2 | Rate limits use express-rate-limit's in-memory store: on Workers each isolate counts alone, so SEC-004 limits stop holding | `middlewares/rateLimits.ts` (12 limiters) | A store backed by the Rate Limiting binding or a Durable Object, behind the existing limiter options | 1–2 days |
| B3 | Work started after the response is cut off unless passed to `ctx.waitUntil`: audit log writes and customer/owner WhatsApp notifications (`queueNotification`) | `lib/audit.ts`, `routes/courier.ts`, `routes/admin/orders.ts`, `routes/admin/order-handoff.ts`, `lib/delivery-attempts.ts`, `lib/platform/audit.ts` | One `runAfterResponse(promise)` helper used everywhere (Node: plain promise; Worker: `waitUntil`) | 0.5 day |
| B4 | Sentry: `@sentry/node` and its diagnostics-channel injection do not run on Workers | `instrument.ts`, `lib/observability.ts`, purge-due cron monitor | `@sentry/cloudflare` wrapping the handler; keep `beforeSend` PII scrub shared | 1 day |
| B5 | Logging: pino transports use worker threads; Railway log fields would change | `lib/logger.ts`, `build.mjs` (pino plugin) | Pino browser mode or a JSON console logger behind the same `logger` export, same redaction list | 0.5 day |
| B6 | PostHog batches 20 events / 10 s in memory; an isolate can die before the flush | `lib/posthog.ts` | `flushAt: 1` or flush via `waitUntil` per request | 0.5 day |

Smaller: `req.ip` (22 uses) must come from `CF-Connecting-IP` instead of `trust proxy`; `index.ts` signal and
`process.exit` handling has no Worker meaning (keep it for the Node entry); the 10 ms CPU limit of the free plan
is too low for Express + Zod + sanitize-html, so Workers Paid is required; bundle size (Express, supabase-js,
Sentry, Zod, sanitize-html) must be checked against the 10 MB limit and the 1 s startup limit, untested here.

## 3. Speed

- **First visit:** the ~13 s comes from App Sleeping on `ecommerce-test` (archived `evolution-whatsapp.md` §2).
  The same note runs `satio-prod` 24/7 (~194 MiB), so production should not see it. Turning sleeping off on test
  removes it for about 2 $/month of RAM (~194 MiB at 10 $/GB-month).
- **Warm requests:** Supabase is in `aws:eu-central-1`. A Worker with placement hint `aws:eu-central-1` would sit
  next to it. The Railway region is not recorded in the repo; if it is in the EU it is a few ms from Frankfurt, so
  per Supabase round trip the gain is small and only adds up on routes with many sequential queries. Not measured: this cloud cannot reach the Railway API host, and measuring a
  Worker needs a deploy (owner's yes).

## 4. Cost per month

| Setup | Cost |
|---|---|
| Railway Hobby only (API + Evolution, test sleeping) | 5 $ with 5 $ usage included; prod API ~194 MiB + Evolution likely stays near it |
| Workers Paid for API + Railway Hobby for Evolution | 5 $ + 5 $ = 10 $; Workers includes 10 M requests and 30 M CPU ms |

Moving the API does not remove the Railway bill while Evolution is self-hosted.

## 5. If the owner says go (plan and rollback)

1. Feature branch `feat/api-on-workers-877`; second entry `src/worker.ts` (`httpServerHandler`) beside `index.ts`,
   both on the same `app`, so CI integration tests keep the Node entry.
2. B3, B5, B6 first (they also help on Node), then B2, B4, then B1.
3. Deploy `satio-api-test` Worker with `placement.region = "aws:eu-central-1"`; point `API_ORIGIN` of
   `satio-storefront-test` at it; measure p50/p95 against Railway for a week.
4. Rollback at any step: set `API_ORIGIN` back to the Railway URL (one var, no code), Railway keeps running.

## 6. Revisit when

- WhatsApp moves to Meta Cloud API (plain HTTPS), so Railway is no longer needed at all; or
- the Railway bill passes about 15 $/month; or
- measured API p95 from Baku stays above ~500 ms on warm requests.

Sources: Cloudflare docs (Express on Workers, Node HTTP, `node:dns`, limits, placement hints, pricing); Railway
pricing plans (Hobby 5 $ incl. 5 $ usage, RAM 10 $/GB-month), read 2026-12-31.
