# AGENTS.md

House rules for every agent session in this repository. Always in context — keep it short.
Scoped rules live in directory-level `AGENTS.md` (`artifacts/store`, `artifacts/api-server`,
`supabase`), loaded when you work there. Skills live in `.claude/skills/`, subagents in
`.claude/agents/`, specs in `docs/tasks/`. How work runs here: `docs/agent-workflow.md`.

## Stack
pnpm workspaces · Node 24 · TypeScript 5.9 · Express 5 API · React + wouter storefront/admin ·
Supabase/Postgres with RLS · Zod validation · Orval codegen from OpenAPI · Vitest · Playwright E2E.

Layout: `artifacts/store` (UI), `artifacts/api-server` (API), `lib/*` (shared, generated),
`supabase/migrations` (schema), `supabase/control-plane` (multi-tenant control plane).

## Commands & Workflows
- `pnpm run typecheck` — full typecheck, must pass before any commit
- `pnpm test:unit` — offline unit tests (runs without database or server)
- `pnpm run audit:invariants` — architectural invariant checks (see skill `audit-invariants`)
- `pnpm run docs:index` — regenerate `INDEX.md` for `docs/` and `prompts/`; CI fails on a stale one.
  Merged phases' docs live in `docs/archive/`, hidden from search by `.ignore`; search it by path
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks/schemas (see skill `openapi-codegen`)
- `pnpm --filter @workspace/api-server run dev` — API on port 5000

## How work is organised
1. **Triage first**:
   - *Phase work* (launch prompt names a spec in `docs/tasks/`, or the change is architectural):
     always follow steps 2–4 — the design-note gate is never skipped.
   - *Simple tasks* without a spec (a bug fix, a test fix, a docs update): resolve directly, skip to step 5.
   - *Multi-file / review tasks*: delegate cleanly to subagents (e.g. `auditor`, `architect`).
     Default routine builders to `flash` (2–4 tasks/round, max 2–3 parallel), run targeted tests
     while iterating, and reserve `pro`/auditors for SQL, money, ledger, and auth/security
     (`docs/agent-workflow.md`, "Sub-agent model tiering & token discipline").
2. Read the spec named in your launch prompt from `docs/tasks/`. Do not ask for it to be pasted.
3. Write a design note to `docs/design-notes/<phase>.md`, commit it, and **stop**. Wait for review.
4. Only after approval, implement in small commits on the phase branch.
5. Make `typecheck`, `pnpm test:unit` and `audit:invariants` pass before declaring done.
   The `api-integration` and `env-validation` projects need Supabase credentials and a running API
   server; they run in CI (`.github/workflows/test.yml`), not in a bare local checkout. Do not
   claim they passed locally — say which tiers you actually ran.

You are expected to propose better approaches than the spec where you see them. Say so in the
design note and explain the trade-off — do not silently deviate during implementation.

## Deny
- Never commit to `main`. Work only on the phase branch you were given.
- Never edit a spec under `docs/tasks/` — specs are written by the architect, not the implementer.
  The `Status: active|deferred` line under each title is the orchestrator's to keep current; when
  a phase merges, its spec moves to `docs/archive/tasks/` (`docs:index` fails on a missing status
  or a live `shipped` one).
  A task may explicitly ask you to add a status header to a non-spec document there; that is the
  only exception, and only for what the task names.
- Never run migrations against a production Supabase project. Local or branch database only.
- Never touch `.env`, secrets, or credentials; never commit them.
- Never change `minimumReleaseAge` in `pnpm-workspace.yaml` — it is a supply-chain guard.
- Never delete or `.skip()` an existing test. If a test breaks, fix the cause or report it.
- Never disable a lint rule or add `@ts-ignore` / `as any` to make a build pass. Fix the type.
- No new file over 200 lines without saying in the design note why it must be that long.
- Never use external PreInvocation hooks or prompt-routing wrapper scripts that introduce interface latency. Manage agent routing purely through internal rules and instructions.

## Conventions
- Migrations: one concern per file, follow the existing timestamped naming in `supabase/migrations/`.
- Every new table: RLS enabled plus explicit policies. Tenant-scoped like the tables around it.
- No column, table, enum value or identifier named after one customer's industry.
- Prefer the simple query. This product serves shops with hundreds of SKUs and tens of sales a day;
  do not add caching, denormalisation or background jobs for volume that does not exist.
- Commit messages: `<type>(<scope>): <what changed>`. Small, reviewable commits.
- Frontend work (HTML, CSS, client-side JS): run `modern-web-guidance` `search` **before** writing
  the code and `retrieve` the matching guide; prefer the platform feature over a hand-rolled
  pattern or a new dependency. Detail in `artifacts/store/AGENTS.md`. Not for API, SQL or tooling.

## Handoff

`docs/STATUS.md` is current state only, and stays near 10 KB. A new handoff **replaces** its
"Start here" block; the block it replaces moves to `docs/archive/status/<date>-<slot>.md` with a
row in that file's History table, in the same commit. Durable process goes to
`docs/agent-workflow.md`, never into STATUS.md — it once grew to 80 KB without this rule.
One fact lives in one file; elsewhere, point to it instead of copying it.

## Audit interface
Your work is reviewed from git, not from chat. Anything that matters must end up in a file:
design notes, code, tests, and migration files. A decision explained only in the chat is lost.

Your notes file is part of the work, and it is checked against the diff. It must contain:
- **Blocked / Assumptions / Not verified** — every question you could not ask, every fact you
  assumed, everything you lacked access to. An empty section means you claim there were none.
- Every test you deleted, renamed, moved or weakened, by name. "None" if none.
- The real output of the commands you ran, not a summary.

Never invent a name. A column, field, enum value, route or setting you write must be one you read
in the file that defines it; if you cannot find it, say so under *Blocked* and stop on that item.
