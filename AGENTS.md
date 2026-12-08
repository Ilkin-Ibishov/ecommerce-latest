# AGENTS.md

These are the house rules for every agent session. This file is always in context, so keep it short. Each scoped
`AGENTS.md` (`artifacts/store`, `artifacts/api-server`, `supabase`) loads when you work in that folder. Skills are in
`.claude/skills/` and subagents in `.claude/agents/`. Current state: `docs/STATUS.md`. Owner decisions:
`docs/decisions.md`. Business rules (the bible): `docs/business-rules.md`. Process: `docs/agent-workflow.md`.

## Stack
pnpm workspaces · Node 24 · TypeScript 5.9 · Express 5 API · React + wouter storefront/admin ·
Supabase/Postgres with RLS · Zod · Orval codegen from OpenAPI · Vitest · Playwright E2E.
Layout: `artifacts/store` (UI), `artifacts/api-server` (API), `lib/*` (shared, generated),
`supabase/migrations` (schema), `supabase/control-plane`.

## Commands
- `pnpm run typecheck`, `pnpm test:unit` (offline: `store-unit` + `env-validation`) and `pnpm run audit:invariants`
  must all pass before you say the work is done.
- `pnpm test:integration` (`api-integration`) needs Supabase credentials and an API server on :5000. It runs in CI
  (`.github/workflows/test.yml`). Never claim it passed locally. Say which tiers you ran (skill `testing-tiers`).
- `pnpm run docs:index` regenerates the `INDEX.md` files. CI fails if one is stale.
- `pnpm --filter @workspace/api-spec run codegen` regenerates the API hooks and Zod schemas (skill `openapi-codegen`).

## How work is organised
- **Phase work** (a spec in `docs/tasks/`, or any architectural change): read the spec, write
  `docs/design-notes/<phase>.md`, commit it and **stop for review**. Implement in small commits only after
  approval. Never skip this design-note step.
- **Simple tasks** (a bug fix, a test fix, a docs fix): fix it directly.
- Suggest a better approach than the spec in the design note, with the trade-off. Never deviate silently.
- Sub-agents default to `flash`, with 2–4 tasks per round and at most 2–3 running in parallel. Use `pro` or an auditor
  only for SQL, money, the ledger and auth (`docs/agent-workflow.md`).
- When a round or phase merges, archive its design note, notes and prompts (no `prompts/` folder stays). `pnpm run docs:size`
  (CI) caps AGENTS/STATUS at 5 KB and non-archive `.md` at 350 KB.
- When a phase merges, `git mv` its spec, design note, audits and prompts to `docs/archive/` in the same PR.

## Deny
- Never commit to `main`. Work only on the branch you were given.
- Never edit a spec under `docs/tasks/`. Only the orchestrator keeps its `Status:` line current.
- Never run migrations against a production Supabase project. Use only a local or branch database.
- Never touch `.env`, secrets or credentials. Never commit them.
- Never change `minimumReleaseAge` in `pnpm-workspace.yaml`. It is a supply-chain guard.
- Never delete or `.skip()` a test. If a test breaks, fix the cause or report it.
- Never add a lint disable, `@ts-ignore` or `as any` to make a build pass.
- No new file over 200 lines unless the design note says why it must be that long.

## Conventions
- Every new table gets RLS plus explicit tenant-scoped policies. Migration rules: `supabase/AGENTS.md`.
- No identifier named after one customer's industry.
- Prefer the simple query. Shops have hundreds of SKUs and tens of sales a day, so no caching or background jobs.
- Commit messages: `<type>(<scope>): <what changed>`.
- Frontend: run a `modern-web-guidance` search before writing UI code (`artifacts/store/AGENTS.md`).

## Audit interface
Work is reviewed from git, not from chat, so a decision explained only in chat is lost. Your notes file must
contain: **Blocked / Assumptions / Not verified** (an empty section claims there were none), every test you
deleted, renamed or weakened, by name ("None" if none), and the real output of the commands you ran.
**Never invent a name.** Every column, route or setting you write must be one you read in the file that defines it
(subagent `schema-verifier`). If you cannot find it, list it under *Blocked* and stop on that item.

## Tracking
Tasks, epics and bugs live in GitHub Issues (labels `type:*`, `area:*`, `priority:p0-p2`). Reference the issue in the
PR (`Closes #n`). Open a bug issue for each new finding.

## Handoff
`docs/STATUS.md` holds current state only and stays under 5 KB. Follow skill `handoff-close`. One fact lives in
one file. Everywhere else, point to that file.
