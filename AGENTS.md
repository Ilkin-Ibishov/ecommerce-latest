# AGENTS.md

House rules for every session; keep this file short and point elsewhere. Scoped
`AGENTS.md` (`artifacts/store`, `artifacts/api-server`, `supabase`) loads when you work in its folder. Skills:
`.claude/skills/`, subagents: `.claude/agents/`. State: `docs/STATUS.md`. Owner decisions: `docs/decisions.md`.
Business rules: `docs/business-rules.md` (index of `docs/rules/`). Process: `docs/agent-workflow.md`.

## Stack
pnpm workspaces · Node 24 · TypeScript 5.9 · Express 5 API · React + wouter storefront/admin ·
Supabase/Postgres with RLS · Zod · Orval codegen from OpenAPI · Vitest · Playwright E2E.
Layout: `artifacts/store` (UI), `artifacts/api-server` (API), `lib/*` (shared, generated),
`supabase/migrations` (schema, control plane in schema `control_plane`).
Hosting: UI on Cloudflare Workers (`main` → test, `production` → prod), API on Railway (manual), Supabase via
workflow (`docs/knowledgebase/test-deployment.md`).

## Commands
- `pnpm run verify` (typecheck, offline unit tests, invariants; one line each when green, logs in
  `.agent-runs/`) must pass before you say the work is done. Open only a failed check's log.
- Never read `supabase/schema.snapshot.txt` (1 MB), `lib/api-spec/openapi.yaml` (400 KB) or `docs/decisions.md`
  whole: grep, then read only the matching lines.
- `pnpm test:integration` (`api-integration`) needs Supabase and an API on :5000; it runs in CI. Never claim it
  passed locally unless you ran it on a local stack. Say which tiers you ran (skill `testing-tiers`).
- `pnpm run docs:index` regenerates the `INDEX.md` files; CI fails if one is stale.
- `pnpm --filter @workspace/api-spec run codegen` regenerates hooks and Zod from `lib/api-spec/openapi.yaml`, the
  single source of the API contract (skill `openapi-codegen`).

## How work is organised
- **Phase work** (a spec in `docs/tasks/`, an epic, any architectural change): write `docs/design-notes/<phase>.md`,
  commit it and **stop for review**. Implement in small commits only after approval.
- **Feature branch:** work that takes several PRs gets `feat/<topic>-<issue>` from `main`. Its PRs target that branch;
  only the finished branch merges into `main`. Checks: local typecheck, unit and invariants on every PR into the
  branch; one manual CI run (`workflow_dispatch`) on a PR that changes the database or money code; full CI on the
  final PR to `main` (owner, #407).
- **v1 slices** (`docs/planning/v1-slices.md`): skill `slice-cycle`. **Simple tasks** (a bug, a test, a docs fix):
  skill `fix-fast`, then the reviewers `docs/agent-workflow.md` § Roles on a PR names for the diff.
- Suggest a better approach than the spec in the design note, with the trade-off. Never deviate silently.
- When work merges, archive its spec, note and audits in the same PR (skill `docs-archive`). After a merge to
  `main`: skill `after-merge`.

## Deny
- Never commit to `main` or push to it. Work only on the branch you were given.
- Never edit a spec under `docs/tasks/`. Only the orchestrator keeps its `Status:` line current.
- Never run migrations against a production Supabase project. Use only a local or branch database.
- Never touch `.env`, secrets or credentials. Never commit them.
- Never change `minimumReleaseAge` in `pnpm-workspace.yaml`. It is a supply-chain guard.
- Never delete or `.skip()` a test. If a test breaks, fix the cause or report it (skill `flake-triage`).
- Never add a lint disable, `@ts-ignore` or `as any` to make a build pass.
- Never raise a `docs:size` budget without the owner's yes; archive finished docs instead.
- No new file over 200 lines unless the design note says why it must be that long.
- **Never invent a name.** Read every column, route or setting from its defining file (subagent `schema-verifier`);
  if missing, list it under *Blocked* and stop on that item.

## Conventions
- Every new table gets RLS plus explicit store-scoped policies and a test that fails with RLS off (skill
  `rls-test`). Migration rules: `supabase/AGENTS.md`.
- A new integration test makes its own store with `createTestStore` (`artifacts/api-server/tests/helpers/test-store.ts`).
- No identifier named after one customer's industry.
- Prefer the simple query. Shops have hundreds of SKUs and tens of sales a day, so no caching or background jobs.
- Commits: `<type>(<scope>): <what changed>`. Tasks and bugs are GitHub Issues; a PR says `Closes #n`. Open a bug
  issue per new finding, milestone `v1 pilot` (blocks the pilot), `v1.1` (soon; when unsure) or `v2` (later).
- A UI PR carries real screenshots from localhost (skill `real-screenshot`).
- Library docs: query Context7 (`context7-mcp`) with the pinned version before writing third-party library code.

## Notes and handoff
Work is reviewed from git, not chat. Notes file contents: skill `builder-round-accept`. Closing a session and
`docs/STATUS.md`: skill `handoff-close`. One fact lives in one file; everywhere else, point to it.
