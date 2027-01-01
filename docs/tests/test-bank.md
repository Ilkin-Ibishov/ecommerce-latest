# Test bank (TestMu AI Test Manager)

All manual and planned test cases live in one place: the TestMu AI Test Manager project
**Satio — Storefront, Admin & POS** (`01MAW5WS70KH1DA2SMG39VHEJ8`). Runs, results and KaneAI
exploration happen there too. This file is the repo's index of that bank, so a session or a PR can see
what is covered without opening TestMu. Owner decision 2026-12-28 (`docs/decisions.md`).

Automated tests stay in the repo (`artifacts/*/tests`, `supabase/tests`, Playwright specs). A case that
one of them proves says so in the Automated column.

## Where things go

| Folder in TestMu | What |
|---|---|
| 00 Smoke | storefront and admin smoke, network hygiene |
| 01–11 | one folder per `docs/rules/NN-*.md` (§1–§11), positive and negative cases |
| 12 Journeys | one end-to-end case per persona goal (`.claude/skills/dev-cycle/cases.md`, "Journeys first") |

## A case

Title `[AREA-NNN] what is checked` (negative cases `AREA-NEG-NNN`, journeys `JRN-NNN`). Fields: description
with the rule (§) and issues, preconditions, steps with an expected outcome each, priority (High, Medium, Low),
type, automation status. Tags:

- `rule-NN`: the rules file the case checks.
- `persona-customer`, `persona-owner`, `persona-seller`, `persona-courier`, `persona-platform-admin`,
  `persona-attacker`: who walks it (personas in `.claude/agents/`).
- `gh-NNN`: the GitHub issue the case comes from or guards. TestMu links only Jira and Azure DevOps, so the
  tag is the link.
- `journey`, `negative`, `regression`, `smoke`, `v1-pilot`; `gap` = no automated test yet;
  `e2e-existing` = a Playwright spec covers it; `found-by-kaneai`; `owner-decision` = the expected result
  waits on an open owner question (keep the case Unverified until it is answered).

## How the bank grows

- **Fixed bug:** the fix PR adds or updates a case tagged `gh-<issue>` and its row in the index.
- **M and L changes:** each journey and case written from `cases.md` becomes a case before merge.
- **KaneAI or a manual run finds something:** check it by hand, open the issue, add the case with
  `gh-<issue>` and, if KaneAI found it, `found-by-kaneai`.
- Writers: Claude through the TestMu connector, Antigravity through its own TestMu MCP. Never delete or archive
  a case; update it. Regenerate the index from `tm_list_test_cases` when cases change.

## Index

[`test-bank-index.csv`](test-bank-index.csv): one row per case (101 on 2026-12-28) with TestMu id, code, folder,
title, priority, automation status, Playwright specs, personas, issues and other tags. Find a case with
`rg 'gh-781|781' docs/tests/test-bank-index.csv` or by folder number.

## Data invariants

Rules that span rows (`STK-`, `MON-`, `ACC-`, `PRC-` IDs) are automated, not bank cases: the queries in
`supabase/invariants/` run on every row the CI suites leave behind (`pnpm db:invariants`),
`ACC-01` is `supabase/tests/tenant_fk_has_store_id.test.sql` and `PRC-01` is in `counter-pricing.test.ts`. A case
that checks one of them names its ID in the Automated column (#812).

## Journeys

Folder 12 runs as Playwright specs in `artifacts/store/tests/e2e/journeys/` on every PR: each journey makes its own
store (`tests/helpers/journey-store.ts`) and checks the saved rows, not only the screen. A step that fails because
of an open issue runs through `knownBug("#n", …)`: CI stays green and the test fails once the issue is fixed, so the
check then becomes a plain assertion. `JRN-007` is marked **Partly Automated** because CI runs without
`PLATFORM_DOMAIN` or control-plane env, so real sign-up and the platform confirm route use stand-ins
(`tests/helpers/journey-signup.ts`). Weekly on a real Android and iPhone: `.github/workflows/journeys-real-devices.yml`.
