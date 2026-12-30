# Design note: the API on Cloudflare Workers

Status: proof of concept; `satio-api-test` deployed on test only (#877). Can the Express API leave Railway and run as a Worker beside the
storefront, placed next to Supabase (`aws:eu-central-1`)? The file:line change list is in the PR description.

## Result

The unchanged Express app runs in workerd through `cloudflare:node`: health check, pino logs, supabase-js to the
test database. Fixes needed: pino's Node build (alias) and loading the app on the first request (express-rate-limit
starts a timer at load). Still to do: rate limits → Workers Rate Limiting binding, Sentry → `@sentry/cloudflare`,
PostHog flush with `waitUntil`.

## Timings from Baku (browser, same-origin, median of the last 10 of 12)

| Call | Railway warm | Placed Worker (`cf-placement: remote-FRA`) | Worker vs Railway |
| --- | --- | --- | --- |
| `/api/healthz` | 110 ms | 173 ms | +58% |
| `/api/public/store-by-host` | 239 ms | 272 ms | +14% |
| `/api/categories` (3+ DB calls) | 153 ms | 229 ms | +49% |

First call: Worker 178 / 349 / 212 ms, Railway 135 / 338 / 211 ms. Railway after 25 min idle: 750 / 1054 / 561 ms;
asleep ~13 s (owner's figure). The Worker never sleeps, but the extra hop Baku edge (GYD) → Frankfurt costs more
than the database calls it saves.

## Decision against the thresholds

- **Move** if the placed Worker is no slower than warm Railway and the integration tests pass on workerd with few
  changes. **Stay** if more than 20% slower or the tests need a big rework.
- Speed: 14–58% slower than warm Railway, over 20% on two of three calls.
- Tests (CI run 52721962047, workerd): 209 of 212 pass. The 3 failures (`audit-labels.integration.test.ts`) are
  audit writes the route does not await; Workers drop work after the response unless it goes through `waitUntil`.
  A small fix.
- **Verdict: Stay on Railway.** Tests are no blocker; speed is. Revisit if Railway sleep or cost becomes the problem
  (the Worker never sleeps) or the shops' users move closer to Frankfurt.

## Cost

Workers Paid: $5/month per account, 10M requests and 30M CPU-ms included; the storefront Workers ride along. The
Free plan's 10 ms CPU is too little for Express. Railway (~$1.5–3/month per API, Hobby $5 after the trial) stays for
Evolution (WhatsApp), so the saving is the API's Railway usage, not the Hobby fee.

## Migration plan (if revisited)

1. Owner yes → Workers Paid.
2. Done on test: `satio-api-test` deployed, timed and run in CI.
3. Await background audit writes through `waitUntil`; rate limits, Sentry, PostHog: one small PR each.
4. Time again; apply the thresholds.
5. Merge the storefront part (the `API` binding serves same-host `/api/*`); unset `VITE_API_URL` on the test build.
   Deploy `satio-api-test` first, or the storefront deploy fails on the missing binding target.
6. Production the same way, after its own yes.

**Rollback:** set `VITE_API_URL` back to Railway, or remove the `services` entry from `wrangler.jsonc` (the Worker
falls back to `API_ORIGIN`). Railway keeps running until production has been on Workers for two weeks.
