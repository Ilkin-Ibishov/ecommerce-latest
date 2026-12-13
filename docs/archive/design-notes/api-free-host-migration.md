# Move the API off Railway to a free host (issue #172)

Status: dropped 2026-12-13. The owner stays on Railway and buys the Hobby plan when the trial ends (`docs/decisions.md`).
Kept as a record only; nothing below was cut over.

## Why
The Railway trial ends about 2027-01-03, and its free plan cannot keep this API running. The owner will not spend
money now. Needs: Express on Node 24, GitHub auto-deploy without a paid token, outbound HTTPS only (UltraMsg
WhatsApp, Supabase), one daily call to `/api/platform/offboarding/purge-due`.

## Comparison (checked 2026-12-07 against each vendor's docs)
| Host | Free? | Card | Idle behaviour | Verdict |
|---|---|---|---|---|
| **Render** free web service | Yes, 750 h/month per workspace (one always-on service is about 744 h) | Not required | Sleeps after 15 min idle, about 1 min cold start | **Recommended**, with a keep-alive ping |
| Google Cloud Run | 2M requests, 180k vCPU-s, 360k GiB-s per month | Billing account needed | Scales to zero, cold start of a few seconds | Best quality, but needs a card and has no hard spend cap. Fallback if a card is acceptable |
| Koyeb | One free web service (0.1 vCPU, 512 MB) | Required, $29 pre-authorisation hold | n/a | Rejected: card |
| Fly.io | No free plan for new accounts, 2 h / 7 day trial | Required | n/a | Rejected |
| Vercel functions | Hobby | No | Fast cold start | Rejected: Hobby is shared with the storefront's 100 deploys a day limit (already hit), request bodies are capped at 4.5 MB (image upload allows 5 MB), and the API's `src/index.ts` listener is not serverless |

Trade-off of Render: the keep-alive ping keeps it awake all month, but the free tier may still restart at any time
and builds on 512 MB RAM are slow. In-memory state (UPCitemdb daily counter) already resets on restart by design.
If sleeping or restarts hurt sellers, the next step is Cloud Run (add a `Dockerfile`, no code change) or a paid plan.

## What this PR adds
- `render.yaml`: Blueprint (free plan, Frankfurt, auto-deploy from `main`, health check `/api/healthz`). It installs only
  `@workspace/api-server...`; verified locally that the filtered install plus build succeeds.
- `.github/workflows/keepalive-api.yml`: pings `/api/healthz` every 5 minutes (free, the repository is public). It skips
  until the secret exists. An UptimeRobot 5-minute monitor on the same URL is more reliable than GitHub's scheduler.
- `RENDER` and `RENDER_SERVICE_ID` count as production markers in `runtime-env.ts` (hard-coded OTP bypass stays impossible),
  with a test case.

## Env vars to copy from Railway (names only)
Render does not read Railway, so copy each value by hand from Railway's Variables tab into Render. Do not copy `PORT`
or any `RAILWAY_*` / `RAILPACK_*` variable. Render sets `PORT`; `NODE_ENV` and `NODE_VERSION` come from the Blueprint.
- Required to boot: `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET` (at least 32 chars; reuse the same value so sessions survive).
- Supabase: `SUPABASE_URL`, `VITE_SUPABASE_URL`, `SUPABASE_ANON_KEY`.
- Routing and CORS: `ALLOWED_ORIGINS`, `PUBLIC_API_URL` (set to the new Render URL), `PLATFORM_DOMAIN`, `LEGACY_FIRST_STORE_HOSTS`,
  `MULTI_TENANT_ACTIVATION`.
- WhatsApp: `ULTRAMSG_INSTANCE`, `ULTRAMSG_TOKEN`.
- Platform and control plane: `PLATFORM_SCHEDULER_SECRET`, `PLATFORM_SECRET_MASTER`, `STORE_PLATFORM_SECRET`,
  `MESSAGING_CREDENTIALS_KEY` (must be identical, or stored per-store credentials cannot be decrypted), `BOOTSTRAP_SECRET`,
  `CONTROL_PLANE_SUPABASE_ANON_KEY`, `CONTROL_PLANE_SUPABASE_SERVICE_KEY`, `PLATFORM_CONTROL_PLANE_URL`,
  `PLATFORM_QUOTA_URL`, `PLATFORM_STATUS_URL`.
- Custom domains: `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`.
Only variables Railway actually has need copying; skip the ones it lacks. Never set `DEV_LOGIN_PHONES`.

## Cutover runbook (owner, about 20 minutes)
1. Sign in at render.com with GitHub (no card). New, Blueprint, pick this repo and `render.yaml`. Paste the values above.
2. Wait for the deploy, then `curl https://<service>.onrender.com/api/healthz` must return `{"status":"ok"}`.
3. Test against the new API without touching Vercel: call a public route, then log in via the owner's phone.
4. Add repository secret `PLATFORM_API_URL` with the Render origin (this also activates the keep-alive). Add an UptimeRobot monitor.
5. Switch the storefront: set Vercel `VITE_API_URL` to `<render url>/api`, update the two `api-production-2c05c05d.up.railway.app`
   rewrites in `vercel.json` (robots, sitemap), add the Render origin to `ALLOWED_ORIGINS`, then redeploy Vercel once
   (batch with other frontend PRs, the deploy limit is tight).
6. The same `PLATFORM_API_URL` secret feeds the daily purge workflow, so it now targets Render too.
   Run "Purge due stores" by hand once and expect HTTP 200.
7. Keep Railway up for a few days, then delete it. Update `docs/knowledgebase/test-deployment.md` and `docs/STATUS.md`.

## Not verified
- A real deploy on Render (needs the owner's account). Cold start time and the 512 MB limit under load are untested.
- Whether Render adds a sleep-after-keepalive restriction later; check its Free docs at cutover.
