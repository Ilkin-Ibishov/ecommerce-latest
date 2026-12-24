---
name: pr-preflight
description: Targeted pre-PR verification based on changed files. Use before pushing, opening a PR, or claiming a fix branch is ready, to catch invariant, doc-index, migration-timestamp, and typecheck issues without wasting minutes on unrelated suites.
---

# PR Preflight

Run diff-scoped checks via `pnpm run preflight` (flags on `scripts/agent/preflight.mjs`: `--base <ref>`, `--skip-typecheck`, `--full-tests`):

1. `audit:invariants` (always).
2. `docs:index:check` and `docs:size` (when `.md` or `docs/` changed).
3. Migration timestamp order vs `origin/main` + `schema.snapshot.txt` reminder (when `supabase/migrations/*.sql` changed).
4. `pnpm run typecheck` and `vitest --run` on changed offline unit tests (`store-unit` / `env-validation`).

Long checks print one line when green and the failure part when red; full logs go to `.agent-runs/<check>.log`.

Before final merge, run `pnpm run verify` (typecheck, unit, invariants) once on the final diff.
