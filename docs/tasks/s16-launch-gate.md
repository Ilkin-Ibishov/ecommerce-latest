# Slice S16: launch gate

Status: in build (branch `claude/s16-launch-gate`).
Plan row: `docs/planning/v1-slices.md` S16. Issues: #168 (smoke test), #229 (independent isolation review),
#230 (production environment). Rules: `docs/rules/01-stores-and-accounts.md`, `docs/tasks/shared-multi-tenancy.md` §8.
Owner sign-off: delegated (Ilkin, 2026-12-13 20:55: "all decisions yours, every PR approved").

## Goal
Everything the code can do before the first real store opens is done and proven: the store boundary has been
reviewed by someone who did not build it, the database refuses the grants nobody needs, production refuses to
start half-configured, and one command walks a new store from sign-up to its first order. What needs the owner's
money, accounts or phone is written down as an ordered runbook, not guessed.

## Out of the code's reach (the owner's steps)
Creating the paid production Supabase project, buying the platform domain (#138) and its wildcard DNS, Vercel Pro,
Railway's Hobby plan, setting production secrets (#135, #136, #137), and signing in with a real WhatsApp code on a
phone. The runbook (criterion 6) lists them in order with the exact names to set.

## Acceptance criteria
### Isolation review (#229)
1. Reviewers with no part in the isolation work review the database boundary (RLS on every table, every
   SECURITY DEFINER function, grants, storage) and the API boundary (store resolution, guards, the
   `getAdminSupabase()` allow-list, per-store sign-in and OTP, sign-up and activation, platform routes), with
   the tables and routes added by S1–S15 in scope. The verdict and every finding with its severity are in
   `docs/archive/audits/s16-isolation-review.md`.
2. Every P0/P1 finding is fixed in this slice with a test; P2 and lower are fixed or opened as issues and listed.
3. `anon` and `authenticated` hold no TRUNCATE, TRIGGER, REFERENCES or MAINTAIN on any `public` or `private`
   table, and the default privileges no longer give them to new tables. A pgTAP test fails if one comes back.
4. A pgTAP test fails when a SECURITY DEFINER function that `anon`, `authenticated` or `public` may execute is not
   on a short reviewed list.

### Production readiness (#230)
5. Where `ensure_rls` comes from is found and written down.
6. `docs/knowledgebase/production-setup.md` is an ordered runbook for the owner: the paid project, migrations,
   grants check, API host variables, Vercel variables and wildcard domain, `NODE_ENV=production`, then the smoke run.
   Names only, never values.
7. The API refuses to start in production without the settings production needs (checked by `env-validation`
   tests), and the OTP test bypass stays off in production.
8. A read-only preflight script checks a database and an API host before opening: every repository migration is
   applied, RLS is on for every table, no forbidden grant, API health answers. It never writes.

### Smoke test (#168)
9. One command runs the launch smoke against an API base URL: a new store signs up and is activated, its owner
   signs in, adds a product with stock and a coupon, a customer places a cash-on-delivery order on the store's host
   with the coupon, the owner sees the order, stock went down by the ordered amount in the same transaction, a
   second store cannot see the first store's order, and an unknown host is answered "store not found".
10. It passes on the local stack, with the output kept in the notes. The run against production with a real
    WhatsApp code is the owner's step and is listed as not verified.

## Not in this slice
Load testing (after the pilot), restoring one store from backup (before the first paying store; tracked),
redesign M2/M3 (#283, #284).
