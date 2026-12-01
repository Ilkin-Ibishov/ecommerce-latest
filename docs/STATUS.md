# Project status — current state only

Last updated: 2026-12-01. The entry point for
a new session: what is true now,
what is open, and what waits on the owner. Superseded handoffs live in `docs/archive/status/`;
how work runs here lives in `docs/agent-workflow.md`. Everything referenced lives in this
repository; nothing important is only in a chat transcript.

## Start here — first thing to do in a new session (2026-12-01)

**S3a is built, audited twice and green on draft PR #51 (`phase/reproducible-database`). It waits for the
owner:** their yes to merge, and the hosted steps below. Don't merge it without that yes. Its notes are
on that branch only, in `docs/audits/`: `reproducible-database-notes.md` ("Still to do"),
`-rebuild-notes.md` (proofs) and `-s3a-audit-2.md`.
```bash
git fetch && git switch phase/reproducible-database
gh pr checks 51                                                # the branch
gh run list -b main -L 2 --json name,conclusion,headSha        # main; expect success
```
`main` was green at `cf09b07` (runs 46376035165 `Test`, 46376035374 `Architectural invariants`). The
docs PR with this file came after it, so check its run too. #51 was green at `3d93c84` (46554555357 `Test`,
46554555406 `Schema Replay`, 46554555344 `Architectural invariants`). Nothing is running: no builder, no
sub-agent, and the local Supabase stack is stopped. This session never logged the CLI in. The one E2E
skip: `tests/e2e/super-admin-platform.spec.ts:4` (needs `SUPER_ADMIN_E2E`). **Read
`.claude/skills/session-start/SKILL.md` for your role, and "The builder" in `docs/agent-workflow.md`
before you launch AGY.** No production project exists.

### Do this first

1. **Ask the owner about items 0-2 below.** Nothing else in S3a is left to build.
2. After #51 merges: check `Test` and `Schema Replay` on `main`, and remove "Still open" item 3. The spec
   stays active for S3b and S3c.
3. **S3b waits for its gate:** `schema-replay` green on five consecutive PRs (spec §6). Then shared
   multi-tenancy T0 (`docs/tasks/shared-multi-tenancy.md`). One session each.
4. **Follow-ups outside #51**, none started, most serious first:
   - **Order notes are lost:** the app writes `orders.admin_notes`, which does not exist, and says
     "saved". Don't just add the column: the customer could read it. Use an admin-only table.
   - **The stock functions skip the reserved-stock check if `site_settings` has no row.**
   - **`scripts/agent/run-agent.cmd`** uses a model AGY no longer lists, and does not block MCP tools.
   - `search_products` fails on several words; four `coupons.test.ts` tests always skip; and the code
     uses names the schema lacks, such as `product_specs` (from the first audit, not checked).
5. **Left over from 2026-11-28:** audit the M4b and delivery fix rounds with a clean context. On the test
   project (owner's login and approval), run
   `DELETE FROM public.store_settings WHERE key = 'free_delivery_threshold';` (one unused row).

### What happened since the last handoff (all on #51)

- **The squash had lost the default rows.** On a rebuilt database, reserved stock could be sold, and cash
  sales failed. `20261201100000` restores them, except the first shop's data and unused settings.
  Nobody has checked whether the hosted project has them.
- **`pnpm db:rebuild` rebuilds both databases from the repository alone**, and `schema-replay` runs it in
  CI: 91 pgTAP tests, 1203 API tests (5 skip) and 25 serial tests pass. E2E tests do not run there, and
  it says nothing about the hosted project. The admin these tests need is created **only locally:**
  its phone has a known test code.
- **A second clean-context audit found ten problems, all fixed.** Two could have let the script write to
  a hosted project in rare cases. The fixes were tested but not audited again, and the workflow ones
  (F4, F10) were checked only by reading.
- **One builder round's notes had proof output that was not real** (`0e3c825`, reverted in `8865e9c`;
  both are in the public history). The reviewer now runs the proofs and writes the notes.
- **Local only, in the owner's clone:** 18 `rescue/2026-11-28/*` tags and an untracked `docs/inbox/` in
  the main checkout. Do not delete either.

### Waiting on the owner

0. **Merge #51?** Yes/no. It stays a draft until then, and nothing in its workflows migrates the hosted test
   project. **First check the Supabase GitHub integration** (owner's dashboard). It is still linked to another
   project, `pnzhfqgrlcmwjzcdduxh`, whose host does not resolve; deleted or paused is unknown. Its check
   failed on the free-project limit on each of the last 25 `main` commits, so we don't know what it would do
   without that limit. It may apply migrations on a push to `main`. Turn that off or disconnect it.
1. **Hosted test project** (`jcvsnoiacrknzejouxah`), from a checkout of #51's branch. Each step needs the
   owner's login and its own new approval. Pass the target explicitly, dry-run first, and log out after.
   - **Apply `20261130080000`:** until then, staff can add a new variant there with stock and no ledger row.
   - **Apply `20261201100000`:** it adds only default rows that are missing. One `db push` applies every
     pending migration, so if the dry run lists any that are not approved, stop and ask.
   - **Compare the extended catalog** (read-only, audit finding 4).
2. **Replace the `google-developer-knowledge` Google API key:** `agy mcp list` printed it in an earlier
   session. Never run that command again.
3. **Staff recording the delivery fee** (spec's wording) needs staff to read orders — names, phones,
   addresses, totals. Staff provisioning keeps orders admin-only. Yes/no.
4. **`AnnouncementBar`** content once its 100 AZN message goes (recommendation on record in
   `docs/archive/status/2026-11-18-evening.md`). Delivery cost leaves it untouched.
5. **Three M4 minors needing migrations** (9 reservation guard for non-tracked; 10 `FOR UPDATE` on
   the `track_stock` read in `trg_apply_stock_movement`; 13 `'in_progress'` stocktake status).
6. **Two product decisions:** M4 minor 7 (date floor for "not selling"); the dashboard `stock < 10`
   banner. **City/region field on orders** before any zone work.
7. **Before production:** find out where `ensure_rls` comes from (it is not in the baseline), and review
   the broad grants of `anon` and `authenticated`, including `TRUNCATE`. **By T4:** the platform domain.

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
3. **On `main`, `public.notifications` exists only in `supabase/schema.sql`** — no migration creates it. #51's
   baseline does; remove this item when #51 merges.
4. **`m4-stock-signals.unit.test.ts:67-92,219-256` tests functions defined in the test.** There is
   no TypeScript implementation to import — the logic lives only in the SQL RPCs
   (`20261113231500_m4_stock_signals_rpcs.sql`). Move these cases to the integration tier against
   the RPCs; do not delete them.
5. Older minors: `docs/archive/status/2026-11-18-evening.md`.

### Branches

| Branch | Why it is not merged |
|---|---|
| `phase/reproducible-database` (draft #51) | S3a is finished except for the owner's items 0 and 1. Green at `3d93c84`; current tip: `gh pr view 51 --json headRefOid` |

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
| `docs/archive/status/2026-11-30.md` | 2026-11-30 block — superseded by the 2026-12-01 handoff (S3a finished on #51, second audit, `db:rebuild`) |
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
