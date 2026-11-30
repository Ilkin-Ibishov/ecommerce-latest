# Project status — current state only

Last updated: 2026-11-28. The entry point for
a new session: what is true now,
what is open, and what waits on the owner. Superseded handoffs live in `docs/archive/status/`;
how work runs here lives in `docs/agent-workflow.md`. Everything referenced lives in this
repository; nothing important is only in a chat transcript.

## Start here — first thing to do in a new session (2026-11-28)

**`main` is at `06a0e3c`** (2026-11-28 branch cleanup): #45 turned the fixed OTP test bypass off
in production (it had sat unmerged since 2026-11-15) and #43 normalised line endings to LF.
`Architectural invariants` run 46170919377 success; `Test` run 46170919271 was running when this
was written — confirm it first. No builder or sub-agent is running.

```bash
gh run list -b main -L 2 --json name,conclusion,headSha       # expect success at d607abf or later
```

The one permanent skip: `tests/e2e/super-admin-platform.spec.ts:4` (needs `SUPER_ADMIN_E2E`).
**Read `.claude/skills/session-start/SKILL.md` for your role.** No production project exists
(`docs/knowledgebase/supabase-projects.md`).

### Do this first

1. **Finish the test project's delivery migration.** `site_settings_delivery` was applied without
   its last line (the tool declined the `DELETE` twice). Run once on `jcvsnoiacrknzejouxah`:
   `DELETE FROM public.store_settings WHERE key = 'free_delivery_threshold';` — nothing reads it.
   Detail: `docs/audits/delivery-cost-notes.md`, "Orchestrator acceptance".
2. **Clean-context adversarial audit of both fix rounds** (spec + `git diff` of the round + the
   invariants only). Both phases were audited *before* their fix rounds; the fix rounds were
   reviewed against the diff by the orchestrator, not audited cold.

### What this session put on `main` (#38–#44)

- **#41 M4b store notifications** and **#42 delivery cost at confirmation**. Each had a
  clean-context audit (M4b: 2 major / 8 minor; delivery: 6 major / 8 minor) and one fix round
  (`prompts/m4b-store-notifications-fix-1.md`, `prompts/delivery-cost-fix-1.md`), recorded in
  `docs/audits/m4b-store-notifications-notes.md` and `docs/audits/delivery-cost-notes.md`.
  Migrations re-timed after `20261118150000` (`…160000` M4b, `…170000-170300` delivery) and applied
  to the test project.
- **Fixes:** #38 stocktake and receipt scans read the scan route's array (both read `.matches`,
  every scan found nothing); #39 till shows translated messages for refused sales, never raw server
  text; #40 the order page's WhatsApp log reads `notifications` (it read a missing
  `notification_queue`).
- **How it was built:** on the owner's instruction (2026-11-28) the fix rounds and fixes were
  written by Claude sub-agents (Sonnet, Haiku) in their own worktrees, not AGY; the AGY M4b run was
  stopped after 15 minutes with no change. Every diff was checked by the `builder-round-accept`
  list; two needed line endings restored (the cause, fixed by #43), one had five new `as any` sent
  back. CI then found four test-only defects, all fixed: a timestamp compared as a string, an inbox
  suite moved to `tests/serial/` (it asserts global-count deltas), component specs missing
  `SettingsProvider`, checkout E2E locators matching the header search form.

### Waiting on the owner

0. **S3a, draft PR #51: apply four migrations to the test project (owner's access).** The baseline is
   in, builds from empty and matched the test project. Its review found three merged fixes missing
   there: staff can insert receipt drafts with posting fields set, `rebuild_on_hand` cannot repair
   stock, and the cost recompute can divide by zero. #51 restores them, tested locally; **the test
   project still has all three problems.** The fourth migration records the existing buckets. Do not
   merge #51 yet: `docs/audits/reproducible-database-notes.md` lists what is left. Shared
   multi-tenancy (approved 2026-11-30) starts after S3a and S3b; T4 needs the platform domain.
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
3. **`public.notifications` exists only in `supabase/schema.sql`** — no migration creates it, so a
   project built from migrations alone lacks the table every WhatsApp message is queued in.
4. **`m4-stock-signals.unit.test.ts:67-92,219-256` tests functions defined in the test.** There is
   no TypeScript implementation to import — the logic lives only in the SQL RPCs
   (`20261113231500_m4_stock_signals_rpcs.sql`). Move these cases to the integration tier against
   the RPCs; do not delete them.
5. Older minors: `docs/archive/status/2026-11-18-evening.md`.

### Branches

Only `main` (PR #37 merged 2026-11-28). `main` is protected by a ruleset since 2026-11-28;
`docs/agent-workflow.md` "Branches".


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
