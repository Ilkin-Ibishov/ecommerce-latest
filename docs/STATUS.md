# Project status — current state only

Last updated: 2026-12-04. The entry point for
a new session: what is true now,
what is open, and what waits on the owner. Superseded handoffs live in `docs/archive/status/`;
how work runs here lives in `docs/agent-workflow.md`. Everything referenced lives in this
repository; nothing important is only in a chat transcript.

## Start here — first thing to do in a new session (2026-12-04)

**`main` is green at `675c52b`** (runs 47393515592 `Test`, 47393515591 `Architectural invariants`). The docs
PR with this file came after it, so check its run too. **A free test deployment of `main` runs.** What it
is and how to redeploy it: `docs/knowledgebase/test-deployment.md`. Nothing is running: no builder, no
sub-agent, and no local Supabase stack. **Read `.claude/skills/session-start/SKILL.md` for your role.** No
production project exists.
```bash
gh pr list --state open                                        # the stack below
gh run list -b main -L 2 --json name,conclusion,headSha        # main; expect success
```

**Four draft PRs form one stack. None goes to `main` before #51:**

| PR | Branch → base | Tip | What | Needs on the test project first |
|---|---|---|---|---|
| #51 | `phase/reproducible-database` → `main` | `3d93c84` | S3a: rebuildable database, `pnpm db:rebuild`, `Schema Replay` | `20261130080000`, `20261201100000` |
| #56 | `fix/stock-settings-row` → #51 | `0e9c5c3` | reserved stock stays safe without a `site_settings` row | `20261202090000` |
| #57 | `fix/order-admin-notes` → #51 | `f347d45` | admin notes saved in an admin-only table | `20261202100000` |
| #59 | `chore/regenerate-db-types` → #57 | `40c112c` | generated types; category links via `product_categories`; `product_specs` table | `20261204090000` |

Order: #51, then retarget #56 and #57 to `main`, then #59 after #57. CI's `Test` and `Schema Replay` run only
on PRs to `main`, so #56, #57 and #59 have only their local proofs (in each PR's notes) until retargeted.
A migration not yet on the test project breaks CI's E2E there, so apply it before merging its PR.

### Do this first

1. **Ask the owner about items 0 and 1 below.** Nothing in the stack is left to build.
2. After each merge: check `Test` on `main`, redeploy the test deployment, and remove the stack row.
   After #51: remove "Still open" item 3. S3b then waits for its gate: `schema-replay` green on five
   consecutive PRs (spec §6). Then shared multi-tenancy T0 (`docs/tasks/shared-multi-tenancy.md`).
3. **AGY is out of quota:** Gemini returned `RESOURCE_EXHAUSTED` on 2026-12-04, with a reset about 134
   hours later. Until then, ask the owner per change whether Claude may write the code. The owner allowed it
   once, for #60.
4. **Follow-ups, none started:**
   - `users.name` is selected at `stocktakes.ts:83` and `reservations.ts:19`, but no such column exists;
   - `search_products` fails on several words;
   - four `coupons.test.ts` tests always skip;
   - casts no longer needed after #59: `cart.ts:55-60`, `DashboardPage.tsx:153-154`;
   - the stale demo scripts `fix-category-links.mjs` and `seed-catalog.mjs` write `__category` rows;
   - the OTP send logs only failures, so a message UltraMsg accepted but never delivered leaves no trace.
5. **Left over from 2026-11-28:** audit the M4b and delivery fix rounds with a clean context. On the test
   project (owner's login and approval), run
   `DELETE FROM public.store_settings WHERE key = 'free_delivery_threshold';` (one unused row).

### What happened since the last handoff

- **Merged:** #55 (handoff), #58 (the AGY launcher blocks MCP tools; new default model), #60 (dead Vercel env
  block and the runtime `/admin/migrate` route removed). The test deployment was created.
- **Owner decisions:** technical choices are the orchestrator's (2026-12-01); keep product specs, free
  plans only for testing, and the owner's phone made admin on the test project (2026-12-04).

### Waiting on the owner

0. **Merge #51?** Yes/no. It stays a draft until then, and nothing in its workflows migrates the hosted test
   project. **First check the Supabase GitHub integration** (owner's dashboard). It is still linked to another
   project, `pnzhfqgrlcmwjzcdduxh`, whose host does not resolve; deleted or paused is unknown. Its check
   failed on the free-project limit on each of the last 25 `main` commits, so we don't know what it would do
   without that limit. It may apply migrations on a push to `main`. Turn that off or disconnect it. On
   2026-12-02 the owner said it was not turned off yet.
1. **Hosted test project** (`jcvsnoiacrknzejouxah`): apply the stack's migrations (table above), each from
   its PR's branch, before that PR merges. Each step needs the owner's login and its own new approval. Pass
   the target explicitly, dry-run first, and log out after. One `db push` applies every pending migration,
   so if the dry run lists any that are not approved, stop and ask. Also **compare the extended catalog**
   (read-only, audit finding 4).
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
7. **Before production:**
   - find out where `ensure_rls` comes from, because it is not in the baseline;
   - review the broad grants of `anon` and `authenticated`, including `TRUNCATE`;
   - create a production Supabase project (Pro) and an API host;
   - run the API with `NODE_ENV=production`, which turns off the OTP test bypass (`0f861a3`).

   **By T4:** the platform domain.
8. **Railway trial** for the test API ends about 2027-01-03. Switch that account to the Free plan before then.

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

The open branches are the four in the stack table above. `main` is protected by a ruleset
(`docs/agent-workflow.md`, "Branches"). Local sub-agent worktrees `agent-*` under `.claude/worktrees/` hold
those branches. Remove them only after their PR merges.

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
in `docs/planning/self-serve-store-creation.md`; six owner decisions in its §10. **Not built.** On
2026-12-04 the owner expected to create a tenant on a landing page before testing. No such page exists, and
creating tenants comes with shared multi-tenancy. The `/platform` super-admin pages belong to the dropped
project-per-store model, and creating a store there only adds a row to the control plane.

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
| `docs/archive/status/2026-12-01.md` | 2026-12-01 block — superseded by the 2026-12-04 handoff (stacked fixes #56, #57, #59; launcher #58; test deployment, #60) |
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
