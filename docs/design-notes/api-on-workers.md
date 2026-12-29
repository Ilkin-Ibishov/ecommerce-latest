# Design note: the API on Cloudflare Workers

Status: proof of concept, not deployed (#877). Can the Express API leave Railway and run as a Worker beside the
storefront, placed next to Supabase (`aws:eu-central-1`)? The file:line change list is in the PR description.

## Result

The unchanged Express app runs in workerd through `cloudflare:node`: health check, pino logs, supabase-js to the
test database. Fixes needed: pino's Node build (alias) and loading the app on the first request (express-rate-limit
starts a timer at load). Still to do: rate limits → Workers Rate Limiting binding, Sentry → `@sentry/cloudflare`,
PostHog flush with `waitUntil`.

## Timings from Baku (browser, median of 10)

| Call | Railway warm | Railway, 25 min idle | Railway asleep | Placed Worker (estimate) |
| --- | --- | --- | --- | --- |
| `/api/healthz` | 205 ms | 750 ms | ~13 s | ~120 ms |
| `/api/public/store-by-host` | 405 ms | 1054 ms | ~13 s | ~150–200 ms |
| `/api/categories` (3+ DB calls) | 285 ms | 561 ms | ~13 s | ~150–200 ms |

Estimate from measured legs: Baku → Cloudflare edge (GYD) 33 ms; Baku → Supabase Frankfurt 158 ms per call. The
placed Worker pays that hop once, then makes its database calls inside Frankfurt. The 13 s is the owner's figure.

## Decision against the thresholds

- **Move** if the placed Worker is no slower than warm Railway and the integration tests pass on workerd with few
  changes. **Stay** if more than 20% slower or the tests need a big rework.
- Speed: the estimate is 40–60% faster than warm Railway; not measured until `satio-api-test` is deployed.
- Tests: all 40 integration files call the API over HTTP, so no test change; CI can run them on workerd
  (manual run, `api_runtime: workerd`). Not run yet.
- **Verdict: Move, pending those two checks.**

## Cost

Workers Paid: $5/month per account, 10M requests and 30M CPU-ms included; the storefront Workers ride along. The
Free plan's 10 ms CPU is too little for Express. Railway (~$1.5–3/month per API, Hobby $5 after the trial) stays for
Evolution (WhatsApp), so the saving is the API's Railway usage, not the Hobby fee.

## Migration plan

1. Owner yes → Workers Paid.
2. `wrangler secret put` the Railway test variables; `wrangler deploy -c wrangler.api.jsonc --env test`.
3. Time the three calls from Baku (warm and after an hour idle), check `cf-placement` is Frankfurt; run CI with
   `api_runtime: workerd`; apply the thresholds.
4. Rate limits, Sentry, PostHog: one small PR each.
5. Merge the storefront part (the `API` binding serves same-host `/api/*`); unset `VITE_API_URL` on the test build.
   Deploy `satio-api-test` first, or the storefront deploy fails on the missing binding target.
6. Production the same way, after its own yes.

**Rollback:** set `VITE_API_URL` back to Railway, or remove the `services` entry from `wrangler.jsonc` (the Worker
falls back to `API_ORIGIN`). Railway keeps running until production has been on Workers for two weeks.
