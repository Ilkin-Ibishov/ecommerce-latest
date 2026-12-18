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

Before final merge, run `pnpm run typecheck`, `pnpm test:unit`, and `pnpm run audit:invariants` once on the final diff.
