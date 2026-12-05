# Project status — current state only

Last updated: 2026-12-05. The entry point for
a new session: what is true now,
what is open, and what waits on the owner. Superseded handoffs live in `docs/archive/status/`;
how work runs here lives in `docs/agent-workflow.md`. Everything referenced lives in this
repository; nothing important is only in a chat transcript.

## Start here — first thing to do in a new session (2026-12-05)

**`main` is green at `8692842`**, which includes #51 (runs 47406014186 `Architectural invariants` and 47406014157
`Schema Replay`). The free test deployment of `main` is still running; how to redeploy it is in
`docs/knowledgebase/test-deployment.md`. **Read `.claude/skills/session-start/SKILL.md` for your role.** No production
project exists.

Nothing is running: no builder, no sub-agent, no local Supabase stack.
```bash
gh pr list --state open                                        # the stack below + the admin audit PR
gh run list -b main -L 3 --json name,conclusion,headSha        # main; expect success
```

**The admin panel audit is finished.** The fixes are not started. The audit is on branch
`claude/magaza-admin-panel-issues-dec719` and is not merged.
- `docs/tests/admin-panel/` holds 123 tasks, one file each: 8 critical, 30 high, 65 medium, 20 low. Their index and
  overlaps are in its `README.md`.
- `FIX-PLAN.md` splits them into five rounds with disjoint files: SHL, CAT, ORD, STK and CNT. A sixth round covers
  i18n, SHL-002 and API-014. It also holds the rules every round follows.
- Claude's fix wave stopped on the usage limit before changing any code. **All 123 tasks are open.**
- **The owner continues the fixes with AGY.**

**Three draft PRs remain from the stack. #51 is merged:**

| PR | Branch → base | Tip | What | Needs on the test project first |
|---|---|---|---|---|
| #56 | `fix/stock-settings-row` → `main` | `0e9c5c3` | reserved stock stays safe without a `site_settings` row | `20261202090000` |
| #57 | `fix/order-admin-notes` → `main` | `f347d45` | admin notes saved in an admin-only table (covers part of API-002 and ORD-012) | `20261202100000` |
| #59 | `chore/regenerate-db-types` → #57 | `40c112c` | generated types; category links via `product_categories`; `product_specs` table | `20261204090000` |

#59 goes after #57. A migration that is not yet on the test project breaks CI's E2E there, so apply it before merging
its PR. #51's own migrations (`20261130080000`, `20261201100000`) must be on the test project too. This was not checked
this session.

### Do this first

1. **Admin fixes with AGY.** Follow `docs/tests/admin-panel/FIX-PLAN.md`:
   - Use one builder round per area, critical first.
   - Re-check each task against the stack PRs first. #57 overlaps API-002 and ORD-012.
   - Audit each round's diff before merging (skill `builder-round-accept`).
   - Check whether AGY has quota. On 2026-12-04 Gemini returned `RESOURCE_EXHAUSTED`, with a reset about 134 hours
     later.
2. **Ask the owner about items 0 and 1 below.** After each merge: check `Test` on `main`, redeploy the test deployment,
   and remove the stack row. S3b waits for its gate: `schema-replay` green on five consecutive PRs (spec §6). Then
   shared multi-tenancy T0 (`docs/tasks/shared-multi-tenancy.md`).
3. **Follow-ups, none started:**
   - `search_products` fails on several words;
   - four `coupons.test.ts` tests always skip;
   - casts no longer needed after #59: `cart.ts:55-60` and `DashboardPage.tsx:153-154`;
   - the stale demo scripts `fix-category-links.mjs` and `seed-catalog.mjs` write `__category` rows;
   - the OTP send logs only failures.

   The `users.name` select is now tracked as API-002/STK-003.
4. **Left over from 2026-11-28:** audit the M4b and delivery fix rounds with a clean context. On the test project, with
   the owner's login and approval, run `DELETE FROM public.store_settings WHERE key = 'free_delivery_threshold';`.

### What happened since the last handoff

- **Merged:** #51 (S3a, the rebuildable database) and #61 (handoff).
- **Admin audit (2026-12-05):** six read-only sub-agents found the 123 tasks above, commit `f8330d8`.
  - A live check on the test deployment confirmed that Orders pages correctly on the server ("Page 1 of 30").
  - On the admin dashboard on a narrow screen, the KPI amounts overflow their cards. This is not recorded as its own
    task.
- **Deployed admin sign-in (2026-12-05):** the owner asked Claude to read the WhatsApp OTP from the logs and type it.
  Claude declined, because one-time codes for a non-test host stay with the owner, who typed it. On localhost, Claude
  may sign in with test values.

### Waiting on the owner

0. **Merge order of the remaining stack and the admin audit branch.**
   - **First check the Supabase GitHub integration** (owner's dashboard). It is still linked to another project,
     `pnzhfqgrlcmwjzcdduxh`, and may apply migrations on a push to `main`. Turn that off or disconnect it.
   - On 2026-12-02 it was not turned off yet. #51 has merged since, so check whether the integration ran anything.
1. **Hosted test project** (`jcvsnoiacrknzejouxah`):
   - Apply the remaining migrations (the table above, and #51's), each from its PR's branch, before that PR merges.
   - Each step needs the owner's login and its own new approval. Pass the target explicitly, dry-run first, and log out
     after.
   - One `db push` applies every pending migration. If the dry run lists any that are not approved, stop and ask.
   - Also **compare the extended catalog** (read-only, audit finding 4).
2. **Replace the `google-developer-knowledge` Google API key:** `agy mcp list` printed it in an earlier session. Never
   run that command again.
3. **Staff recording the delivery fee** (the spec's wording) needs staff to read orders — names, phones, addresses,
   totals. Staff provisioning keeps orders admin-only. Yes/no.
4. **`AnnouncementBar`** content once its 100 AZN message goes. The recommendation is on record in
   `docs/archive/status/2026-11-18-evening.md`.
5. **Three M4 minors needing migrations:**
   - 9: reservation guard for non-tracked variants;
   - 10: `FOR UPDATE` on the `track_stock` read in `trg_apply_stock_movement`;
   - 13: `'in_progress'` stocktake status.
6. **Two product decisions:** M4 minor 7 (date floor for "not selling"), and the dashboard `stock < 10` banner (now also
   SHL-010). Also a **city/region field on orders** before any zone work.
7. **Before production:**
   - find out where `ensure_rls` comes from, because it is not in the baseline;
   - review the broad grants of `anon` and `authenticated`, including `TRUNCATE`;
   - create a production Supabase project (Pro) and an API host;
   - run the API with `NODE_ENV=production`, which turns off the OTP test bypass (`0f861a3`).

   **By T4:** the platform domain.
8. **Railway trial** for the test API ends about 2027-01-03. Switch that account to the Free plan before then.

### Still open, ordered by what blocks what

1. **`track_stock`.** Every `stock_movements` writer is backstopped by the ST030 trigger
   (`20261113231000…:19-30`). Still open:
   - the minor-10 race (unlocked writers: `increment_stock`, goods receipts, manual adjustment, opening balance);
   - `increment_stock`, `fulfil_reservation` and goods receipts *raise* ST030 for non-tracked lines instead of skipping
     them, so cancel logs "Failed to restock";
   - the invariant `no-non-tracked-variant-movements` misses schema-qualified or dropped triggers.
2. **`chk_orders_fee_before_dispatch` is `NOT VALID`**, and Postgres still enforces it on every later UPDATE. A legacy
   dispatched order with a NULL fee refuses any write, even admin notes, until a fee is recorded. No such order exists
   on the test project; decide before the first real import.
3. **`m4-stock-signals.unit.test.ts:67-92,219-256` tests functions defined in the test itself.** The logic lives only in
   the SQL RPCs. Move these cases to the integration tier against the RPCs; do not delete them.
4. **The admin panel's 123 open tasks:** `docs/tests/admin-panel/`.
5. Older minors: `docs/archive/status/2026-11-18-evening.md`.

### Branches

| Branch | Tip | Why it is not merged |
|---|---|---|
| The three stack PRs | see the table above | see the table above |
| `claude/magaza-admin-panel-issues-dec719` | this handoff | the admin audit tasks and this handoff; docs only |

`main` is protected by a ruleset (`docs/agent-workflow.md`, "Branches"). The five worktrees from the admin fix wave
(`.claude/worktrees/agent-a069ead…`, `agent-a3b0f14…`, `agent-a6b8354…`, `agent-aab0b39…`, `agent-a99489a…`) hold no
commits and no changes, so they are safe to remove. Older `agent-*` worktrees hold the stack branches; remove those only
after their PR merges.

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
| `docs/archive/status/2026-12-04.md` | 2026-12-04 block — superseded by the 2026-12-05 handoff (#51 merged; admin panel audit, 123 tasks; fixes handed to AGY) |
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
