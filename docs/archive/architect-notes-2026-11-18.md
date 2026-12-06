# Architect notes — 2026-11-18 evening (go-live readiness)

From: the architect (Claude, claude.ai project session), for the Claude Code session.
Owner has read the summary and asked for these to be executed in your sessions.

This file is **untracked** in the main checkout. First action: move it to
`docs/tasks/architect-notes-2026-11-18.md` on a small docs branch, commit, PR, merge — so it lives
in git like every other spec. Then work the list. Product/money decisions stay the owner's; each
such item is marked **OWNER** — prepare the options, do not decide.

Verified against `origin/main` = `b753517` unless stated. Line numbers may drift; re-check.

---

## Context: what changed in the plan

The owner intends: **DB on Supabase, API on Railway, frontend on Vercel**, and **Sentry + PostHog
before go-live**. The roadmap so far records what happened; the next block of work is making a
production environment exist and be observable. Engineering phases beyond the in-flight one wait.

**Ordering rule:** do not disturb the running staff-provisioning build (`phase/staff-provisioning`,
active as of 18:50 today). Finish and merge it through the normal audit loop. After it: P0 in order,
then P1. **M4b and delivery-cost are parked** until the owner sets a go-live date — they are not
needed to open the shop.

---

## P0 — Go-live blockers (engineering-only, no owner answer needed unless marked)

### P0.1 Production must be buildable from the repo alone
`docs/knowledgebase/supabase-projects.md` records that the live test project's schema was applied
by hand and that the repo's own `schema.sql` + `migrations/` were incomplete (several gaps were
found and fixed; the note says assume more exist). A production project created from the repo will
therefore be missing objects we cannot see today. This is the single largest go-live risk.

Goal: an **empty** Postgres → apply tracked SQL (schema + migrations + control-plane) → full test
suite green. Make it a CI job that runs every PR.
Suggested approach (your call): `supabase start` (local stack in the GH Actions runner) or a
Supabase branch; seed with `scripts/seed-test-data.ts`; run unit + integration + E2E against it.
Acceptance: the job is green, and it is the job integration/E2E tests run against.

Side effect worth taking: a fresh DB per run **removes the PostgREST 1000-row cap problem**
(STATUS "Still open" item 1) at the root, and stops the shared test project from serialising CI
(#17). Check worktree `fix/tests-row-cap` (locked, at `b753517`) first — someone started on the cap.

### P0.2 Login is a single point of failure on an unofficial WhatsApp gateway
`routes/auth.ts:26-27` — every login (customers, cashier, admin) is OTP via `sendWhatsAppOTP`
→ UltraMsg (`lib/whatsapp.ts`), an unofficial WhatsApp Web gateway. If that number is restricted
by WhatsApp or UltraMsg is down, **nobody can sign in, including the till during opening hours.**
Deliverable: a short design note `docs/design-notes/auth-resilience.md` with options, e.g.
(a) staff/admin fallback sign-in that does not depend on WhatsApp, (b) official WhatsApp Cloud API
or an SMS provider for OTP, (c) a health check + Sentry alert on OTP send failures.
**OWNER** picks the provider (cost). The fallback for staff is engineering and can be proposed now.
Also: `auth.ts:~78` recovery path calls `admin.auth.admin.listUsers({ perPage: 1000 })` and searches
the page — fails silently past 1000 auth users. staff-provisioning adds `find_auth_user_by_phone`;
reuse it here once that phase merges.

### P0.3 Deployment config is hardcoded to one environment
`vercel.json` `build.env` hardcodes `VITE_API_URL` (an old `*.up.railway.app` URL) and
`VITE_SUPABASE_URL` for project ref `pnzhfqgrlcmwjzcdduxh` — **not** the CI project
(`jcvsnoiacrknzejouxah`). Every Vercel environment (preview, production) would point at the same
API/DB. Move these to Vercel per-environment variables; remove them from `vercel.json`.
Read-only: identify what `pnzhfqgrlcmwjzcdduxh` is and record it in the knowledgebase. Do not modify it.

### P0.4 Frontend ↔ API origin, cookies, and the rate limiter's notion of "IP"
Vercel (`*.vercel.app`) and Railway (`*.up.railway.app`) are different sites. Decide and document:
- **Preferred:** custom domains on one registrable domain (`app.<domain>` → Vercel,
  `api.<domain>` → Railway). Avoids third-party-cookie problems (Safari ITP) and keeps CORS simple.
- If instead the API is proxied through a Vercel rewrite, `req.ip` becomes Vercel's egress IP and
  the global limiter (`app.ts`, 100 req/min) becomes **one bucket shared by all customers** — the
  exact failure CI hit in #23, but in production. `trust proxy` is `1`; verify the real hop count on
  Railway in staging by logging `req.ip` and `X-Forwarded-For` once.
- `express-rate-limit` uses the in-memory store and `lib/rate-limiter.ts` keeps daily counters in
  memory. Correct for **one** Railway instance only. Add a rule to `.agents/rules/express5-api.md`:
  "replicas > 1 requires a shared store first".

### P0.5 Region
The test project is `ap-south-1` (Mumbai). Users are in Azerbaijan, and Railway has no India region
(US West/East, EU West Amsterdam, SE Asia Singapore). For production: **Supabase `eu-central-1`
(Frankfurt) + Railway EU West (Amsterdam)**. API↔DB distance is paid on every query of every
multi-step RPC; keep them close. Record the decision in the knowledgebase.

### P0.6 Production project creation runbook (do not execute — prepare)
`docs/knowledgebase/production-runbook.md`: create project (Pro plan — Free pauses after 7 days and
has no backups, already noted in the knowledgebase), apply schema via the P0.1 path, env vars per
service, merge `fix/otp-bypass-production` + `NODE_ENV=production` (existing launch gate),
`ALLOWED_ORIGINS`, Sentry/PostHog keys, smoke test list, rollback. **OWNER** creates paid accounts.

---

## P1 — Observability (owner decided: Sentry + PostHog)

### P1.1 Sentry — errors and distributed traces
- Backend `@sentry/node` initialised before other imports (`instrument.ts`), and
  `Sentry.setupExpressErrorHandler(app)` before the existing central `errorHandler`.
  `build.mjs` already externalises `@sentry/profiling-node` — check whether that is template residue.
- Frontend `@sentry/react` with `tracePropagationTargets` = the API origin, so one trace spans
  browser → Railway. CORS must let `sentry-trace` and `baggage` through (the `cors` package reflects
  requested headers by default — verify in staging, don't assume).
- `release` = git SHA on both sides; upload source maps in CI and do not ship them publicly.
- `environment` = production / staging / ci. CI should not send events (or send to a separate env).
- **PII:** `beforeSend` scrubs phone numbers, OTP codes, request bodies on `/auth/*`. Phones are the
  user identifier in this app; treat them as PII everywhere, including breadcrumbs and pino logs.
- **The blind spot:** most business logic lives in Postgres functions/triggers. Sentry will only see
  "rpc failed". Wrap `supabase.rpc(...)` in one helper that attaches RPC name, Postgres `code`,
  `hint`, `details` to the Sentry scope (no PII params). Make RPCs raise with stable error codes.

### P1.2 Silent-correctness monitor — the part Sentry cannot do
A wrong stock number throws no exception. Port the invariants that are SQL-checkable to a
**scheduled production job** (GitHub Actions cron or `pg_cron`; your call), reporting as a Sentry
Cron check-in and failing loudly:
- ledger sum per variant = projected stock
- no negative stock where not allowed
- no `stock_movements` rows for `track_stock = false` variants (also STATUS open item 2 — the
  defect itself needs fixing; the monitor proves it stays fixed)
- no expired reservation still holding quantity
- no stock row for a virtual/derived-availability variant
Same SQL should run in CI against the P0.1 database.

### P1.3 PostHog — product analytics
- EU cloud host. `identify` by user id, never phone.
- Session replay: mask all inputs and text on `/admin` and the till by default. **OWNER** decides
  whether replay is on for admin at all.
- PostHog does errors too — **don't enable it**; Sentry owns errors, one source of truth.
- Small event taxonomy, documented in `docs/knowledgebase/analytics-events.md`: product_viewed,
  add_to_cart, checkout_started, order_placed, otp_requested, otp_failed, counter_sale_completed.
  `otp_failed` rate is the early warning for P0.2.

### P1.4 Uptime and alert routing
`/api/health` (create if missing; include a cheap DB round-trip) monitored externally (Sentry Uptime
or similar). Alerts must reach a **phone** (e.g. Telegram/WhatsApp-to-owner integration), not only
email. **OWNER** chooses the channel.

---

## P2 — Data safety and deploy discipline

- **Backups:** Supabase Pro daily backups + an **own** nightly logical dump (GitHub Actions →
  external storage, encrypted). The ledger is financial history. Document and run one **restore
  drill** into a scratch project; record the time it took.
- **Three independently deployed parts → schema skew.** Deploy order is migrate → API → frontend,
  and migrations must be backward compatible with the previous API (expand/contract). Add this to
  `.agents/rules/migrations.md` as a rule with an example.
- Environments: production, staging (owner demos, pre-release smoke), CI ephemeral (P0.1). The
  current shared test project should not become "staging" by accident.

## P2b — Unblock the catalogue (design note only, then owner yes)
The 500-product catalogue is the go-live blocker that has not moved in 20 days. Write
`docs/design-notes/bulk-catalogue-import.md`: spreadsheet (CSV/XLSX) + a folder of images →
products + one variant each, dry-run preview with row-level errors, idempotent re-run, no SKU
required (the second prospect has no SKU codes; names + images are the identity). It is also the
second-tenant onboarding tool (roadmap M5). **OWNER** approves before implementation.

---

## P3 — Housekeeping

- `STATUS.md` says "`main` is green at `ab4afaa`" — `main` is `b753517` now (#25 merged). Update.
- Handoff ritual: one `STATUS.md` commit per session on the working branch. No separate handoff
  branches/PRs (there were ~10 this month). Process cost is now visible in the commit mix
  (since 1 Nov on main: 135 `docs`, 56 `feat`).
- The main checkout sits on stale `m4/stock-signals`; several worktrees under `.claude/worktrees/`
  are stale. Clean up per `docs/agent-workflow.md` "Branches" (keep locked/session-owned ones).
- The architect's `git fetch` left `.git/objects/maintenance.lock`; it was moved to
  `.git/stale-maintenance-lock-claude`. Safe to delete.

## Done when
P0.1–P0.5 merged, P0.6 runbook written, P1.1–P1.4 merged and verified in a staging deploy with one
deliberately thrown error visible end-to-end (browser → API → RPC context) in Sentry.
