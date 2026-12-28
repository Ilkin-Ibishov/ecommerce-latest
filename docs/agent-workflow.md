# How work runs here

Durable process, not status. `docs/STATUS.md` says what is true today and is rewritten every
session; this file says how the project is worked and changes rarely. One fact lives in one place:
where another file owns a topic, this file points to it instead of repeating it.

## Where things are

House rules and scoped files: `AGENTS.md`. Business rules: `docs/business-rules.md` (index) and `docs/rules/`.

1. `docs/tasks/`: specs, owned by the architect. `docs/design-notes/`: proposals written before code.
   `docs/audits/`: reviews and agent notes for open work. `docs/tests/admin-panel/`: open admin findings.
2. `docs/decisions.md`: the owner's decisions. `docs/knowledgebase/`: operational facts (index in its `README.md`).
   Tool and environment gotchas for agents: `docs/knowledgebase/agent-ops-gotchas.md`.
3. `docs/archive/`: merged phases and fixed findings. `.rgignore` hides it from search, so search it by path. When a
   phase merges, archive its docs in the same PR (skill `docs-archive`).

## The pipeline

Spec → design note → architecture review → implement → adversarial audit → verdict → fix → merge.
The design note is written and reviewed **before** any code. Rules per step (the design note's two questions, briefing
the auditor, accepting a round): skills `session-start` and `builder-round-accept`.

v1 is built in slices (`docs/planning/v1-slices.md`); the `slice-cycle` skill maps this pipeline to its gates and
the `ba` and `qa` agents.

`scripts/audit/check-invariants.mjs` runs the invariant checks, one file each in `scripts/audit/rules/`, in CI.
Every audit finding that can be expressed mechanically should become one.

## Roles on a PR

v1 slices run the full cycle (skill `slice-cycle`). Any other PR (an issue, a bug from the owner's testing) gets
only the roles its diff needs, each in a fresh session that did not write the code.

| Role | Runs when | Hands on | Before merge |
|---|---|---|---|
| `ba` (BA/PO) | an issue adds or changes behaviour | acceptance criteria in the issue | each has a test or is under Not verified |
| `auditor` (QA) | code changes beyond UX, copy, i18n, a11y | verdict as a PR comment | PASS, or FIX items fixed and rechecked |
| `money-reviewer` | stock, cost, prices, payments, till, migrations | verdict as a PR comment | PASS, a database test per change |

A UX, copy, i18n or a11y-only PR gets the main session's diff check, a docs-only PR none. The owner's test
steps in the issue go to the auditor as cases to try. Antigravity does not load `.claude/agents/`: open the role
by telling the session to act as `.claude/agents/<role>.md`, in a new conversation.

**Does a role earn its place?** A finding that needs a fix becomes an issue labelled `found-by:<role>`; a bug
the owner finds after merge gets `found-by:owner-test`. Every 5 merged PRs, count them by label. Drop a role
with no real finding in its last 5 runs. If `found-by:owner-test` does not fall, the roles are not helping.

## Sub-agent model tiering & token discipline

Claude sub-agents are the builders; `flash` and `pro` are AGY's Gemini tiers, for when the owner asks for AGY. Claude
sub-agents use Haiku for lookups and
mechanical work (`doc-finder`, `schema-verifier`, `ci-triage` pin it) and Sonnet or the main model
for judgement and adversarial audits (`auditor`, `architect` inherit the main model).

Rules from 2026-12-06, when five parallel `High` builders plus five full-diff auditors exhausted quota mid-wave:

- **AGY's default model is `flash`, never `inherit` (`High`).** Use `flash` for routine UI,
  CRUD, validation, test, docs, and finisher rounds. Reserve `pro` (or heavier models) strictly
  for SQL migrations, stock-ledger/money logic, auth/security changes, and adversarial audits.
- **Keep rounds small and concurrency bounded.** At most **2–3 focused sub-agents** in parallel
  (never five heavy models at once), with **2–4 related tasks** per round so turns stay short and
  finish cleanly without quota-induced restarts.
- **Read slices, not whole catalogs.** Never load entire multi-thousand-line files
  (`supabase/schema.snapshot.txt`, `remote_schema.sql`) into a sub-agent context — grep for the
  table/function and read only the matching line range.
- **Run targeted tests during iteration; run the full suite once.** While coding, run only the
  touched test files (`pnpm exec vitest run --project store-unit <file>`). Run `pnpm run verify` once at
  final verification (or once on the integrated branch).
- **Audit selectively.** Which reviewer runs on which diff: § Roles on a PR.
- **Claude sub-agents as builders** (owner, 2026-12-18): Sonnet for normal rounds (~150k tokens each), Haiku for
  mechanical work. Put "no new `as any`" and "never show server text" in the prompt.

## AGY CLI (only when the owner asks for it)

How to launch it, its quirks and its open security items: `docs/knowledgebase/agy-builder.md`.

## Safety hooks

`scripts/agent/hooks/` holds two hooks that both agents run: `pre-tool-guard.mjs` refuses a push to `main`, a
force-push, reading `.env` and commands on the production Supabase project; `stop-invariants.mjs` runs the
invariant and docs checks when a turn ends with changes. Antigravity loads them from `.agents/hooks.json`, Claude
Code from `.claude/settings.json`. A new rule goes into the script once, with a case in
`artifacts/api-server/tests/unit/agent-hooks.test.ts`.

## Branches

`main` plus short-lived PR branches named `<type>/<scope>`; work of several PRs goes through a feature branch
(rule and checks: `AGENTS.md` › How work is organised). `production` is the deploy branch for the production
storefront and database (`docs/knowledgebase/test-deployment.md`). No `develop`. GitHub enforces:

- **Ruleset `main`**: changes arrive only through a PR, merged as a merge commit, with `unit` and
  `integration-e2e` green (`unit` also runs the invariants). No force-push, no deletion. Repository admins may bypass on a
  PR only (a cancelled `integration-e2e` run, a Supabase quota outage) — say why in the PR.
  The ruleset covers `main` only, so a feature branch has no required checks: run them as `AGENTS.md` says.
- **Automatically delete head branches** is on; squash and rebase merges are off.
- **Audit and prompt notes merge with their phase branch** (or a docs PR); design notes get their
  own PR as soon as they are written. Side branches that never merge are how records got lost.
- **A record that must outlive its branch gets a tag** `archive/<name>` before the branch goes.
- **A session that ends merged removes its worktree and local branch.** A worktree that is the
  `cwd` of an unarchived Claude session belongs to that session: archive the session first.
- **Windows leaves the folder behind** after `git worktree remove` (pnpm junctions). Delete it with
  `cmd /c rmdir /s /q <dir>`, which does not follow junctions.

- **Before deleting a branch, run `git cherry origin/main <branch>`** and tag any commit it lists
  (`archive/<name>`). "The feature is on `main`" does not prove the branch is redundant. A branch kept for later
  needs a PR the same day, or it gets forgotten (`fix/otp-bypass-production` sat 286 commits behind with no PR).
