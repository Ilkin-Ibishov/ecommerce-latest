# Design note: seller free-trial tracking (#217)

Status: approved by delegation (Ilkin 2026-12-07 "decide and continue"; CTO delegation 2026-12-08). Follows `self-serve-signup-pricing.md` §3.

## 1. Problem
Trial is promised (14 days) but nothing records when it ends. We charge by hand, so we need to see who is past their trial. No lockout and no billing now.

## 2. Change
- Shared DB: `stores.trial_ends_at` and `stores.trial_expired_at` (both nullable `timestamptz`). Migration applies cleanly to an empty database and to one with rows: existing stores get `null` (no trial, never flagged).
- `POST /api/public/signup` sets `trial_ends_at = now + TRIAL_DAYS` (env, default 14, integer 0-365; invalid value falls back to 14). Helper in `lib/trial.ts`.
- `GET /api/admin/trial` (store admin): `{ data: { trial_ends_at, trial_expired_at, days_left, state } }`, state is `none | active | expired`.
- `POST /api/platform/trials/expire-due` (scheduler token, like purge-due): sets `trial_expired_at = now` for stores with `trial_ends_at <= now` and `trial_expired_at is null`, writes one platform audit entry per store, returns the ids. The existing daily workflow `purge-due.yml` calls it as a second step.
- Extending or clearing a trial is a manual `update stores set trial_ends_at = ..., trial_expired_at = null` for now.

## 3. Trade-offs
- Columns live on the shared `stores` table, not the control plane: shared migrations auto-apply (Host Migrate), control-plane SQL is manual. A control-plane copy can come with billing.
- The flag is stored (not only derived) so the scheduler can later act on the transition (message the owner) exactly once.
- No enforcement: an expired store keeps working. Billing stays manual.
- Deploy order: merge (migration applies) before the API deploy, otherwise signup inserts a missing column.
