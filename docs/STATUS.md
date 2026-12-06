# Project status — current state only

Last updated: 2026-12-06. The entry point for
a new session: what is true now,
what is open, and what waits on the owner. Superseded handoffs live in `docs/archive/status/`;
how work runs here lives in `docs/agent-workflow.md`. Everything referenced lives in this
repository; nothing important is only in a chat transcript.

## Start here — first thing to do in a new session (2026-12-06)

**`main` is at `c6dd308` with zero open PRs.** On `c6dd308`, `Architectural invariants` (47649031128) and
`Schema Replay` (47649031076) passed; `Test` (47649031031) was in progress when this handoff was written — check its
final status first. **The free test deployment of `main` (`c6dd308`) is live:** Railway API redeployed (`{"status":"ok"}`
at `/api/healthz`) and Vercel storefront (`https://ecommerce-latest-six.vercel.app`) is Ready. How to redeploy:
`docs/knowledgebase/test-deployment.md`. **Read `.claude/skills/session-start/SKILL.md` for your role.** No production
project exists.

Nothing is running: no builder, no sub-agent, no local Supabase stack, and the Supabase CLI is logged out.
```bash
gh pr list --state open                                        # expect none
gh run list -b main -L 3 --json name,conclusion,headSha        # main; expect success
```

**Admin panel Wave 1 (Critical + High) is merged (#62) and live on the test deployment.**
- All 5 disjoint areas (`STK`, `CAT`, `ORD`, `SHL`, `CNT`) were fixed, independently audited in clean contexts,
  audit-fixed, verified with `pnpm db:rebuild --skip-api` (11 pgTAP files / 144 assertions), and merged in #62.
  Fix notes: `docs/tests/admin-panel/notes/{STK,CAT,ORD,SHL,CNT}-fix-notes.md`.
- **Remaining in `docs/tests/admin-panel/`:** Medium & Low tasks (~85), the Wave 2 i18n round (`CAT-021`, `ORD-019`,
  `STK-019`, `CNT-017`, `SHL-015`), `SHL-002` (`adminJson<T>`), `API-014` (OpenAPI drift), plus two DB-level follow-ups
  acknowledged in Wave 1 notes (`STK-004`/`API-003` line immutability trigger, `CAT-008` staff variant RLS policy).
- **Sub-agent model tiering & token discipline** is now codified in `AGENTS.md` and `docs/agent-workflow.md` (`flash`
  default for routine builders, 2–4 tasks/round, max 2–3 parallel, targeted tests while iterating, `pro`/auditors only
  for SQL/money/ledger/auth).

### Do this first

1. **Structural mini-refactor before Medium/Low Wave 2:** land `SHL-002` (typed `adminJson<T>`) and `API-013` (shared
   Postgres error → HTTP status helper) in small `flash` rounds so remaining admin fixes are smaller and safer.
2. **Continue admin panel Wave 2** (Medium/Low + i18n) or move to **S3b** (`Schema Replay` has now passed on 5
   consecutive PRs: #51, #56, #57, #59, #62 — S3b gate met) and **Shared Multi-Tenancy T0**
   (`docs/tasks/shared-multi-tenancy.md`). Align any larger architectural refactor with T0 rather than doing it twice.
3. **Follow-ups, none started:**
   - `search_products` fails on several words;
   - four `coupons.test.ts` tests always skip;
   - cast no longer needed after #59: `cart.ts:55-60` (`DashboardPage.tsx` was replaced in #62);
   - the stale demo scripts `fix-category-links.mjs` and `seed-catalog.mjs` write `__category` rows;
   - the OTP send logs only failures;
   - narrow-screen admin dashboard KPI card overflow (observed 2026-12-05).
4. **Left over from 2026-11-28:** audit the M4b and delivery fix rounds with a clean context. On the test project, with
   the owner's login and approval, run `DELETE FROM public.store_settings WHERE key = 'free_delivery_threshold';`.

### What happened since the last handoff

- **Merged (#56, #57, #59, #62):**
  - #56 (`fix/stock-settings-row`), #57 (`fix/order-admin-notes`), #59 (`chore/regenerate-db-types` + `product_specs`),
    and #62 (`fix/admin-panel-wave-1`, bundling the 123 audit tasks from `claude/magaza-admin-panel-issues-dec719` plus
    all Wave 1 Critical/High fixes across STK, CAT, ORD, SHL, CNT and the token-discipline rules).
- **Hosted test project (`jcvsnoiacrknzejouxah`):** applied `20261204090000_product_specs.sql` (#59) and the four Wave 1
  RPC migrations (`20261205120000`–`20261205120300`, #62). Earlier #51/#56/#57 migrations were already applied. Logged
  out after pushing.
- **Test deployment redeployed** from `origin/main` (`c6dd308`): Railway `api` healthy (`{"status":"ok"}`), Vercel
  `ecommerce-latest` Ready.

### Waiting on the owner

1. **Hosted test project (`jcvsnoiacrknzejouxah`):** **compare the extended catalog** (read-only, S3a audit finding 4).
   Also confirm the old Supabase GitHub integration (`pnzhfqgrlcmwjzcdduxh`, now `INACTIVE`) is disconnected in the
   dashboard.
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

No open PRs. `main` is protected by a ruleset (`docs/agent-workflow.md`, "Branches"). Local worktrees from merged
stack branches (`#51`, `#56`, `#57`, `#59`, `#62`) and the five empty Claude admin-fix worktrees are safe to remove.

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
| `docs/archive/status/2026-12-05.md` | 2026-12-05 block — superseded by the 2026-12-06 handoff (#56, #57, #59, #62 Wave 1 merged; test deployment redeployed) |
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
