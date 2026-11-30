# Project status — current state only

Last updated: 2026-11-30. The entry point for
a new session: what is true now,
what is open, and what waits on the owner. Superseded handoffs live in `docs/archive/status/`;
how work runs here lives in `docs/agent-workflow.md`. Everything referenced lives in this
repository; nothing important is only in a chat transcript.

## Start here — first thing to do in a new session (2026-11-30)

**Continue on `phase/reproducible-database` (draft PR #51), not on a branch cut from `main`.** S3a lives
there, with its notes: `docs/audits/reproducible-database-notes.md` (that branch only).
```bash
git fetch && git switch phase/reproducible-database
gh pr checks 51                                                # the branch
gh run list -b main -L 2 --json name,conclusion,headSha        # main; expect success
```
`main` was green at `0e56bfd` (runs 46363272022 `Architectural invariants`, 46363272031 `Test`); the
docs PR with this file came after it, so check its run too. Nothing is running: no builder, no
sub-agent, the local Supabase stack is stopped, and the CLI is logged out. The one permanent skip:
`tests/e2e/super-admin-platform.spec.ts:4` (needs `SUPER_ADMIN_E2E`). **Read
`.claude/skills/session-start/SKILL.md` for your role.** No production project exists.

### Do this first

1. **Have #51 audited by someone who did not build it, before merging.** The orchestrator wrote most
   of S3a itself, against the `session-start` rule, so nobody independent has reviewed it. Use a
   clean-context `auditor` with the spec, the design note and the diff. Focus on the baseline
   review's verdicts, the four new guards and fixes, and the edits to `check-invariants.mjs`.
2. **Finish S3a** (the notes' "Still to do"). Start with the seed: `seed:test` creates no variants, so
   tests that need them will probably fail on a rebuilt database. Then `schema.snapshot.sql`,
   `db:rebuild`, the control-plane chain, `schema-replay` (pgTAP, anon probe, `api-integration` on
   the rebuilt database) and the documents that still name `schema.sql`.
3. Then S3b, then shared multi-tenancy T0 (`docs/tasks/shared-multi-tenancy.md`). One session each.
4. **Left over from 2026-11-28:** on the test project, run
   `DELETE FROM public.store_settings WHERE key = 'free_delivery_threshold';` (one row, still there on
   2026-11-30; nothing reads it), and audit the M4b and delivery fix rounds with a clean context.

### What happened since the last handoff

- **Merged:** #45 OTP test bypass off in production, #43 LF, #37 messaging specs, #46 branch cleanup
  and the `main` ruleset, #47 owner's answers, #48 business plan, #49 faster CI (docs-only PRs skip
  the database job) with a dashboard fix, #50 reproducible-database spec, #52 break-even fix, #53
  shared multi-tenancy spec.
- **On #51:** the test project's schema, pulled as one baseline, builds from empty. Its catalog matches
  the test project except for one equivalent `CHECK` and the new insert guard. Not compared:
  comments, `ensure_rls`, and what the platform manages. The old SQL is archived. The
  invariant checker now reads the CLI's quoting; that was proven on eight bad statements only.
- **Four database bugs fixed on #51**, with 27 pgTAP tests run only on the local stack; CI does not
  run them yet. Three were merged fixes missing from the test project, applied there on 2026-11-30:
  posting fields on staff receipt drafts, `rebuild_on_hand`, and the cost replay. The fourth, stock
  on variant insert, is **not** applied there.
- **Owner's decisions:** squash to a baseline; shared multi-tenancy before production, with one
  account per store and phone and a later launch.
- **Local only, in the owner's clone:** 18 `rescue/2026-11-28/*` tags (`docs/agent-workflow.md`,
  "Branches") and an untracked `docs/inbox/` in the main checkout. Do not delete either.

### Waiting on the owner

0. **Log in so `20261130080000_guard_variant_on_hand_insert` can go to the test project.** Until then,
   staff can add stock there without a ledger row. From a checkout of #51's branch:
   `pnpm exec supabase login`, then `link jcvsnoiacrknzejouxah` if it is not linked. Dry-run first;
   expect exactly that one migration.
   **Before production:** find out where `ensure_rls` comes from (left out of the baseline), and
   review the broad table grants, `TRUNCATE` included, held by `anon` and `authenticated` (#51's
   notes). **By T4:** the platform domain.
1. **Staff recording the delivery fee** (spec's wording) needs staff to read orders — names, phones,
   addresses, totals. Staff provisioning keeps orders admin-only. Yes/no.
2. **`AnnouncementBar`** content once its 100 AZN message goes (recommendation on record in
   `docs/archive/status/2026-11-18-evening.md`). Delivery cost leaves it untouched.
3. **Three M4 minors needing migrations** (9 reservation guard for non-tracked; 10 `FOR UPDATE` on
   the `track_stock` read in `trg_apply_stock_movement`; 13 `'in_progress'` stocktake status).
4. **Two product decisions:** M4 minor 7 (date floor for "not selling"); the dashboard `stock < 10`
   banner. **City/region field on orders** before any zone work.

### Still open, ordered by what blocks what

1. **`track_stock`.** Every `stock_movements` writer is backstopped by the ST030 trigger
   (`20261113231000…:19-30`). Open: the minor-10 race (unlocked writers: `increment_stock`, goods
   receipts, manual adjustment, opening balance); `increment_stock`, `fulfil_reservation` and goods
   receipts *raise* ST030 for non-tracked lines instead of skipping them (cancel logs "Failed to
   restock"); the invariant `no-non-tracked-variant-movements` misses schema-qualified or dropped
   triggers.
2. **`chk_orders_fee_before_dispatch` is `NOT VALID`**, which Postgres still enforces on every
   later UPDATE: a legacy dispatched order with a NULL fee refuses any write (even admin notes)
   until a fee is recorded. None exists on the test project; decide before the first real import.
3. **`public.notifications` exists only in `supabase/schema.sql`** — no migration creates it. #51's
   baseline does; remove this item when #51 merges.
4. **`m4-stock-signals.unit.test.ts:67-92,219-256` tests functions defined in the test.** There is
   no TypeScript implementation to import — the logic lives only in the SQL RPCs
   (`20261113231500_m4_stock_signals_rpcs.sql`). Move these cases to the integration tier against
   the RPCs; do not delete them.
5. Older minors: `docs/archive/status/2026-11-18-evening.md`.

### Branches

| Branch | Why it is not merged |
|---|---|
| `phase/reproducible-database` (draft #51) | S3a is unfinished and needs an independent audit. Its tip: `gh pr view 51 --json headRefOid` |

`main` is protected by a ruleset; `docs/agent-workflow.md` "Branches".

## Open — business, blocking go-live, not engineering

**Items 1 and 2 have not moved since 29 Oct — twenty days across six sessions, while five
engineering phases shipped and a sixth was specced.**

1. The 500 products' names, prices and photos. Nobody is assigned; the website cannot launch empty.
   Engineering completing M4 and M5 still leaves a finished, empty system.
2. Design-partner agreement and the monthly price. Still nothing signed and no price set. Each
   further phase raises the sunk cost without raising the chance of revenue, and negotiating a
   price from a finished product is harder than from an unfinished one, because the other side
   can see it was built anyway.
**Production and the "Create your own store" homepage** (owner request, 2026-11-28): business plan
in `docs/planning/self-serve-store-creation.md`; six owner decisions in its §10.

3. **Answered 2026-11-28 (owner):**
   - *Gift wrapping, gift card/message, engraving* — build for both: the shop decides per service
     whether it is charged. Each is a `track_stock = false` variant: it sells, prints on the
     receipt, writes no stock movement. Free means price 0 — not verified that every price check
     accepts 0. Needs "Still open" item 1 (`track_stock`) first.
   - *Second shop's internet* — fully reliable. M3b (the offline queue) stays dropped for both shops.
   - *Named fields on the receipt (VÖEN, address)* — no; the M3 spec §11 stays as it is. The
     accountant's written "a plain non-fiscal receipt is enough" (2026-11-13) is still to be filed
     under `docs/knowledgebase/`.
   - *Gift certificates or store credit* — no (answered 2026-11-18). The deferred row in
     `docs/tasks/warehouse-roadmap.md` stands; re-open only as its own phase.

The numbered technical open items from earlier phases are in
`docs/archive/status/phase-state-m1-m4.md`.

## History

Superseded handoffs, archived verbatim. Nothing here is read at session start.

| File | Session |
|---|---|
| `docs/archive/status/2026-11-28.md` | 2026-11-28 block — superseded by the 2026-11-30 handoff (reproducible database S3a, shared multi-tenancy decision) |
| `docs/archive/status/2026-11-18-late-night.md` | 2026-11-18 night block — superseded by the 2026-11-28 session (M4b and delivery cost accepted and merged, #38–#42) |
| `docs/archive/status/2026-11-18-night.md` | 2026-11-18 evening block — superseded by the night session (staff provisioning shipped and audited, #21–#34) |
| `docs/archive/status/2026-11-18-evening.md` | 2026-11-18 afternoon block — superseded by the evening review session (three notes reviewed, #21) |
| `docs/archive/status/2026-11-18-afternoon.md` | 2026-11-18 afternoon — docs archived and deduplicated, CI fixed and sped up (#15-#19) |
| `docs/archive/status/2026-11-18-morning.md` | 2026-11-18 morning — agent-context modularization items A-F, `.kiro/` and `ltm/` removed |
| `docs/archive/status/2026-11-17-evening.md` | 2026-11-17 evening — the orders subtotal_azn fix and the reservations locale key |
| `docs/archive/status/2026-11-16-evening.md` | 2026-11-16 evening — three merges (storefront, counter sale, M4 follow-ups) |
| `docs/archive/status/2026-11-16-afternoon.md` | 2026-11-16 afternoon |
| `docs/archive/status/2026-11-16-morning.md` | 2026-11-16 morning |
| `docs/archive/status/2026-11-15.md` | 2026-11-15 — M4 |
| `docs/archive/status/2026-11-13.md` | 2026-11-13, and the 2026-11-10 first fully green CI |
| `docs/archive/status/phase-state-m1-m4.md` | M1-M4 phase state and the long numbered technical open list |
