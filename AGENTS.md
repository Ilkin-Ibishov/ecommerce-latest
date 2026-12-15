# AGENTS.md

These are the house rules for every agent session. This file is always in context, so keep it short. Each scoped
`AGENTS.md` (`artifacts/store`, `artifacts/api-server`, `supabase`) loads when you work in that folder, through the
one-line `CLAUDE.md` beside it. Skills are in `.claude/skills/` and subagents in `.claude/agents/`. Current state:
`docs/STATUS.md`. Owner decisions: `docs/decisions.md`. Business rules (the bible): `docs/business-rules.md`, an index
of one file per section in `docs/rules/`. Process: `docs/agent-workflow.md`.

## Stack
pnpm workspaces · Node 24 · TypeScript 5.9 · Express 5 API · React + wouter storefront/admin ·
Supabase/Postgres with RLS · Zod · Orval codegen from OpenAPI · Vitest · Playwright E2E.
Layout: `artifacts/store` (UI), `artifacts/api-server` (API), `lib/*` (shared, generated),
`supabase/migrations` (schema, control plane in schema `control_plane`).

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
- **v1 slices** (a row in `docs/planning/v1-slices.md`): follow skill `slice-cycle` (gates G0–G5, `ba` and `qa`
  agents, gap log). The owner signs off at G1 (design) and G4 (demo).
- **Simple tasks** (a bug fix, a test fix, a docs fix): fix it directly, then run the reviewers that
  `docs/agent-workflow.md` § Roles on a PR names for the diff.
- Suggest a better approach than the spec in the design note, with the trade-off. Never deviate silently.
- AGY (Gemini) builds the phase code. Its tiers: `flash` by default, `pro` only for SQL, money, the ledger and auth.
  Claude sub-agents: Haiku for lookups and mechanical work, Sonnet or the main model for judgement and audits.
  2–4 tasks per round, at most 2–3 in parallel (`docs/agent-workflow.md`).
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
- **Never invent a name.** Every column, route or setting you write must be one you read in the file that defines it
  (subagent `schema-verifier`). If you cannot find it, list it under *Blocked* in your notes and stop on that item.

## Conventions
- Every new table gets RLS plus explicit tenant-scoped policies. Migration rules: `supabase/AGENTS.md`.
- No identifier named after one customer's industry.
- Prefer the simple query. Shops have hundreds of SKUs and tens of sales a day, so no caching or background jobs.
- Commit messages: `<type>(<scope>): <what changed>`. Tasks and bugs live in GitHub Issues; a PR says `Closes #n`. Open
  a bug issue for each new finding. Give each issue a milestone: `v1 pilot` (blocks the pilot), `v1.1` (soon after),
  `v2` (later); unsure: `v1.1`.
- API contract: `lib/api-spec/openapi.yaml` is the single source; zod and hooks are generated (skill `openapi-codegen`).
- Frontend: run a `modern-web-guidance` search before writing UI code (`artifacts/store/AGENTS.md`).

## Notes and handoff
Work is reviewed from git, not chat. What a notes file must hold: skill `builder-round-accept`. Closing a session
and `docs/STATUS.md`: skill `handoff-close`. One fact lives in one file; everywhere else, point to it.
