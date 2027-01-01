---
name: dev-cycle
description: The entry point for every change, by Claude or Antigravity. Size the work S, M or L, then run that tier's gates and persona reviews so the business logic, every user journey and every case is proven before merge. Use before you start any issue, bug, feature or refactor, and before you open or merge a PR.
---

# Development cycle

Every change gets a tier before any code. The tier decides what is written before coding, which personas review it
and what the PR must show. Small work stays fast; work that can lose money, stock, data or a customer gets a full
review. CI checks the PR's tier line (`scripts/agent/check-pr-tier.mjs`). When unsure between two tiers, take the higher.

## 1. Size it

| Tier | Any one of these makes it this tier |
|---|---|
| **L** | a new user-facing flow or screen · a new or changed business rule (`docs/rules/`, `docs/decisions.md`) · a new table, or a migration that changes how stock, cost, prices, payments, the till or courier cash behave · auth, sign-in, roles/RBAC, RLS or tenant isolation changes · customer messages (WhatsApp) on a new event · plans, billing, trial · work that needs more than one PR (feature branch, `AGENTS.md`) · store + API + database all change |
| **M** | behaviour changes inside an existing flow · any migration · any diff in stock, money, orders, courier, auth or permission code · a new per-shop setting · two layers change (store, API, database) · more than ~300 changed lines outside tests and generated files |
| **S** | a bug fix that restores documented behaviour in one place · copy, i18n, style, a11y · a test, docs, config |

CI also computes a minimum from the paths (a migration, `docs/rules/`, money/stock/order/auth code, two layers or
over 300 code lines → M; store, API and database together → L).
A PR below that minimum fails unless it carries `Tier override: <why>`.

## 2. Gates per tier

| Step | S | M | L |
|---|---|---|---|
| Before code | read the issue; reproduce the bug | acceptance criteria (Given/When/Then) in the issue, with the journeys and cases from [cases.md](cases.md) that apply (agent `ba`) | `product-owner` scope note → `ba` spec in `docs/tasks/` → `architect` design note → **owner yes** (skill `slice-cycle` G0–G1) |
| Tests | one test that failed before the fix | a test per criterion; money/stock in `supabase/tests` | `qa` test plan and red tests before code (G2), then per criterion |
| Self-review | `senior-dev` checklist, by the builder | same | same |
| Independent review (fresh session, no builder notes) | none; the main session's diff check | one session: `senior-dev` + each affected user persona; `ux-designer` if UI; `auditor` if logic changes | separate sessions: `auditor`, `security-reviewer`, `qa` evidence (G4); one session for `ux-designer` + every affected user persona |
| Specialists | — | `money-reviewer` / `security-reviewer` when §3 triggers them | same, always checked |
| Proof | `pnpm run preflight`, then `pnpm run verify` | + each criterion has a passing test or sits under **Not verified** | + owner saw the demo and said yes |
| PR | tier line, S gates | + review verdicts linked, deploy note | + spec, design note, all verdicts, archive (`docs-archive`) |

Every tier: a fixed bug gets a regression case tagged `gh-<issue>`; in M and L each journey and case from the
criteria becomes a case. Cases live in the TestMu test bank, indexed in `docs/tests/test-bank.md`.

A business question nobody has answered stops that point only: write it as a gap (`slice-cycle` § Gap log) and ask
the owner through the PM.

### Review rounds (owner, 2026-12-28)
A round is every independent reviewer of the tier running once on one commit. At most **2 rounds** per PR.
- Each finding is labelled **blocker** (wrong money or stock, data loss, security or tenant isolation) or **nit**
  (everything else, the auditor's major and minor included). A verdict with only nits counts as PASS.
- Fix a round's blockers, and the nits that are quick, in one push. Only a fixed blocker starts round 2; a nit never does.
- After round 2 only blockers are fixed, and only the persona that found one rechecks that point. No round 3: a
  blocker that still cannot be fixed goes to the owner.
- Every nit left open goes into **one** follow-up issue per PR, linked in the PR. Then merge.

## 3. Personas

Each is a short checklist in `.claude/agents/`. Claude spawns it as a subagent; Antigravity opens a new conversation
and says "act as `.claude/agents/<name>.md`". Give a reviewer the issue or spec, its acceptance criteria and
`git diff main...<branch>`, never the builder's notes.

| Persona | File | Runs when |
|---|---|---|
| Product owner | `product-owner` | L, before the spec: value, scope, package, owner decisions |
| Business analyst | `ba` | M and L: rules and acceptance criteria |
| Senior full-stack developer | `senior-dev` | every tier (self-review); M and L independent |
| QA engineer | `qa` (proof), `auditor` (breakage) | M if logic changes, always in L |
| UI/UX designer | `ux-designer` | any screen change in M and L |
| Shop owner | `shop-owner` | admin, settings, reports, plans |
| Staff (seller, cashier, warehouse, courier) | `staff` | admin screens staff use, roles, courier app |
| Customer | `customer` | storefront, checkout, order tracking, messages |
| Security and data | `security-reviewer` | auth, roles, RLS, new tables, personal data, public endpoints |
| Money and stock | `money-reviewer` | stock, cost, prices, payments, till, migrations |

User personas (shop owner, staff, customer) walk the journeys in the criteria as that person, on the changed screens
and API, and report where the journey breaks, confuses or contradicts a rule. Batching several lenses in one session
is fine for M; adversarial reviewers (`auditor`, `security-reviewer`, `money-reviewer`) each get their own session.
Start a round's sessions together on the same commit, never one after another.

## 4. Keep it light

- S must not cost more than the fix. No issue rewrite, no reviewer session.
- Locally, run only the tests the change touches; the full database and integration suites run in CI
  (`docs/agent-workflow.md` § targeted tests), never again per review round.
- Do not spawn a persona the diff does not touch: a storefront-only change needs no `staff` pass.
- Every 5 merged PRs, count `found-by:<persona>` labels (`docs/agent-workflow.md` § Does a role earn its place?).
  A persona with no real finding in its last 5 runs is dropped from M.
- When the same mistake comes back twice, turn it into a check in `scripts/audit/rules/`, a test or a line here.
