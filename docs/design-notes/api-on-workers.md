# Design note: the API on Cloudflare Workers

Status: proof of concept, **not deployed**. Question: can the Express API in `artifacts/api-server` leave Railway
and run as a Worker beside the storefront Worker, and is it faster? Evidence: local `wrangler dev` (workerd) and
timings taken in the browser from Baku on 2026-12-29. The WhatsApp `evolution` service stays on Railway.

## Answer so far

- **It runs.** The unchanged Express app boots in workerd through `cloudflare:node`. `/api/healthz` answers, pino
  logs JSON lines and supabase-js reaches Supabase test over HTTPS. Two fixes were needed (below); no route changed.
- **Speed: not proven yet.** A placed Worker can only be timed after a deploy, which needs the owner's yes. The
  network legs measured from Baku suggest it will be faster than warm Railway (estimate below).
- **Tests: not run yet.** CI can now run the 40 integration tests against workerd (manual run, `api_runtime:
  workerd`). That run is the second half of the decision.
- **Verdict: Move, pending two checks.** Deploy `satio-api-test` and time it. Run the integration tests on workerd.

## Measurements (Baku, browser, 12 calls, median of the last 10)

| Call | Railway warm (ams) | Railway, first call after 25 min idle | Railway asleep | Placed Worker (estimate) |
| --- | --- | --- | --- | --- |
| `/api/healthz` (no database) | 205 ms | 750 ms | ~13 s (owner's figure) | ~120 ms |
| `/api/public/store-by-host` (store lookup) | 405 ms | 1054 ms | ~13 s | ~150–200 ms |
| `/api/categories` (store, platform status, categories, counts: 3+ calls) | 285 ms | 561 ms | ~13 s | ~150–200 ms |

After 25 min Railway had not gone to sleep yet, so the true sleep figure is the owner's. The admin GET was replaced by `/api/categories`: it makes as many database calls, and an admin call needs a sign-in.

The network legs behind the estimate:

- Baku → Cloudflare edge: a Worker-only answer (`/llms.txt`) takes **33 ms**; the edge is `colo=GYD` (Baku).
- Baku → Supabase Frankfurt: one PostgREST read takes **158 ms**.
- A placed Worker = Baku → GYD, then Cloudflare's own network to Frankfurt (about 120 ms in total, like the first
  hop to Supabase), then each database call inside Frankfurt (a few ms each, instead of Amsterdam → Frankfurt now).

Cold start on Workers: an isolate starts in well under a second, and it does not sleep the way Railway does.
Locally the first request took 1.4 s (Windows, app loaded on the first request), and the next ones about 40 ms.
The real figure comes from the deploy.

## What was built

| File | What |
| --- | --- |
| `artifacts/api-server/src/worker.ts` | Worker entry: loads the app on the first request, `handleAsNodeRequest(3000, …)`, `X-Forwarded-For` from `CF-Connecting-IP` |
| `wrangler.api.jsonc` | Worker `satio-api` / env `test` = `satio-api-test`, `nodejs_compat`, `placement.region = "aws:eu-central-1"`, no `workers.dev` URL |
| `artifacts/api-server/src/lib/startup-checks.ts` | The three startup checks moved out of `index.ts`, shared by Node and the Worker |
| `cloudflare/worker.ts` | Optional `API` service binding: same-host `/api/*` is forwarded to it; the Worker's own API reads (bootstrap, SEO, PWA) go through it too. No binding: nothing changes |
| `wrangler.jsonc` | `/api/*` in `run_worker_first`; `env.test` binds `API` → `satio-api-test` |
| `.github/workflows/test.yml` | Manual input `api_runtime: node \| workerd`; workerd starts `wrangler dev` on :5000 |

The binding uses `fetch()` on the default entrypoint, because RPC calls do not follow placement. Same host means
no cross-origin call and no CORS preflight; the store app already defaults to `/api` when `VITE_API_URL` is unset
(`artifacts/store/src/lib/api.ts:2`).

## Change list for a real move

Done in the proof of concept:

1. **pino browser build** — wrangler picks pino's `browser` build, which lacks `pino.symbols`, so `pino-http` throws
   at load (`app.ts:5`). Fix: `alias` in `wrangler.api.jsonc` to pino's Node build.
2. **Timers at load** — express-rate-limit's memory store starts a `setInterval` when a limiter is created
   (`middlewares/rateLimits.ts:83`), which Workers forbid outside a request. Fix: `worker.ts` loads the app lazily.
3. **pino-pretty** — runs in a worker thread (`lib/logger.ts`); off on Workers.

Still to do:

| Area | Where | Change |
| --- | --- | --- |
| Rate limits | `middlewares/rateLimits.ts:83,93,102,111,127,136,147,157,167,188,198`, `routes/admin/products-import.ts:16` | Memory counters are per isolate, so a limit can be passed by hitting several isolates. Move to the Workers Rate Limiting binding: all windows are 60 s, which it supports (`period` 10 or 60). Counts are per Cloudflare location and approximate; the placed Worker runs in about one location, so this is close to today's single Railway process. Keep `express-rate-limit` with a custom store that calls the binding, so handlers and 429 bodies stay. |
| Daily counter | `lib/rate-limiter.ts:23` (barcode lookups, 100/day) | Per isolate, so the daily cap can be overshot. Move to a table row or KV. |
| Uploads | `lib/single-file-upload.ts:2` (multer, memory storage; used by `routes/admin/products-upload.ts:14`, `routes/product-images-shared.ts:16`, `routes/site-settings-upload.ts:15`) | Not tested on workerd yet (needs a sign-in). Largest file is 10 MB, well inside the 128 MB isolate memory. If busboy fails, parse with `request.formData()` in `worker.ts`. |
| Logging | `lib/logger.ts:1`, `app.ts:5` | Works: JSON lines reach Workers Logs (`observability` on). `pid`/`hostname` are fake; drop them. |
| Sentry | `instrument.ts:1`, `lib/observability.ts:1`, `routes/platform/offboarding-purge-due.ts:7` | `@sentry/node` is not loaded by `worker.ts` (no `instrument.ts`), so the Worker reports no errors. Swap to `@sentry/cloudflare` (`withSentry` around the fetch handler) behind the same `reportError`/`flushSentry` helpers; keep the PII `beforeSend`. |
| PostHog | `lib/posthog.ts:27` (`flushAt: 20`, `flushInterval: 10_000`) | An isolate can be dropped before the 10 s flush, losing events. Flush with `waitUntil` from `cloudflare:workers` after each request, or `flushAt: 1`. |
| In-memory caches | `lib/store-host-cache.ts:13` (30 s), `lib/store-origins.ts:4` (60 s), `middlewares/platformStatus.ts:44` (60 s), `lib/store-hooks/quota-io.ts:38` (60 s), `lib/r2-client.ts` via `lib/object-storage.ts:7` | Per isolate. They stay correct: each has a TTL, and an invalidation in one isolate (`invalidateStoreHostCache`) leaves others stale for at most 30–60 s, as with several Railway replicas. No new cache (AGENTS.md). |
| Dev OTP store | `lib/otp.ts:51,54` | Per isolate; dev only. Fine. |
| R2 | `lib/r2-client.ts:81` (`aws4fetch`) | Works as is (it is `fetch`). Later: an R2 binding removes the access keys and the signing. Optional. |
| Body limits | `middlewares/jsonBodyLimit.ts`, `app.ts` (2 MB tunnel, 16 KB webhook) | Unchanged; Workers Paid accepts 100 MB bodies. |
| CPU | — | Free plan: 10 ms CPU per request, too little for Express. Workers Paid: 30 s default. Needed. |
| Connections | many `Promise.all` reads | 6 open outgoing connections per request; a 7th waits. Check the widest `Promise.all` routes in the deploy test. |
| Startup | bundle 5.0 MB / 1.08 MB gzip | Limit 64 MiB, 1 s startup: the app is loaded on the first request, not at startup. |
| Process hooks | `index.ts:26–60` (`listen`, `process.on`, `SIGTERM`) | Node only; `worker.ts` does not import `index.ts`. |
| Client IP | `app.ts:30` (`trust proxy` 1) | `worker.ts` sets `X-Forwarded-For` from `CF-Connecting-IP`, so a client cannot choose its bucket. |
| Release name | `lib/config.ts:20` (`RAILWAY_GIT_COMMIT_SHA`) | Set `SENTRY_RELEASE` from the Worker version instead. |

## Integration tests on workerd

All 40 `*.integration.test.ts` files call the API over HTTP on :5000; only 5 unit tests import the app in-process
(they stay on Node). So the test code needs no change: CI swaps the server. `CLOUDFLARE_INCLUDE_PROCESS_ENV=true`
gives the Worker the step's env (local Supabase URL and keys, test-only rate-limit switches). Run it by hand:
Actions → Test → Run workflow → `api_runtime: workerd`. Wrangler comes from `npx wrangler@4.177.0`; a real move
adds it as a pinned devDependency (the `minimumReleaseAge` guard then applies).

## Cost

| | Railway now | Workers |
| --- | --- | --- |
| API, test + prod | about $1.5–3/month per service, trial ends ~2027-01-03, then Hobby $5/month | Workers Paid $5/month per account: 10M requests and 30M CPU-ms included, then $0.30/M requests |
| Storefront Workers | free | still free inside the same Paid plan |
| Evolution (WhatsApp) | stays on Railway | — |

At tens of sales a day the API stays far inside the included 10M requests. Railway Hobby is still needed for
Evolution, so the move saves the API's usage on Railway, not the Hobby fee.

## Migration plan

1. Owner yes → upgrade the account to Workers Paid.
2. Deploy `satio-api-test`: `wrangler secret put` for each Railway test variable (owner or CI; never in git), then
   `wrangler deploy -c wrangler.api.jsonc --env test`. No public URL (`workers_dev: false`).
3. Time it from Baku (same three calls, warm and after an hour idle) through a temporary route; check
   `cf-placement` shows Frankfurt. Run CI with `api_runtime: workerd`. Apply the thresholds: **Move** if no slower
   than warm Railway and the tests pass with few changes; **Stay** if more than 20% slower or the tests need a
   big rework.
4. Do the "Still to do" list (rate limits, Sentry, PostHog first), one small PR each, on a feature branch.
5. Merge this PR's storefront part: `satio-storefront-test` binds `API` and serves `/api/*`. Unset
   `VITE_API_URL` on the test build so the store calls `/api`. Watch for a week.
6. Production: the same with `satio-api` and the `production` branch, after its own yes.

**Rollback** (any step): set `VITE_API_URL` back to the Railway URL and redeploy the storefront, or remove the
`services` entry from `wrangler.jsonc` (the Worker falls back to `API_ORIGIN`). Railway keeps running until
production has been on Workers for two weeks, so a rollback is a config change, not a rebuild.

Merge order matters: the storefront deploy fails while `env.test` binds a Worker that does not exist, so
`satio-api-test` is deployed before this PR merges.

## Trade-offs

- Containers were rejected: they sleep too (`sleepAfter`).
- Hyperdrive is not needed: the API uses PostgREST over HTTPS, not a Postgres connection.
- Alternative: keep Railway and stop the sleep (always-on Hobby). Simpler, but Amsterdam stays one hop away from
  Frankfurt on every database call, and the browser still makes cross-origin calls.
