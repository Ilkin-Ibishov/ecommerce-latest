# Admin fix round C — data-integrity

Branch: `claude/admin-fix-c-data-integrity` (already checked out in this worktree; commit here, never on main).
Other rounds run in parallel in other worktrees: keep diffs minimal, no reformatting, no moving/renaming files. In the notes file list every shared file you touched that other rounds likely touch too (e.g. products.ts, admin pages, locale files) so merge conflicts are easy to resolve.

Read first: `AGENTS.md`, and the "Rules for every round" section of `docs/archive/admin-panel/FIX-PLAN.md`.
Task files: `docs/tests/admin-panel/<ID>-*.md` or `docs/archive/admin-panel/<ID>-*.md`. Read each yourself.

Tasks: API-007, API-009, STK-012, ORD-016, ORD-017, STK-022, CAT-025, CAT-027, CAT-014, CAT-023, SHL-017, SHL-010, SHL-016, CNT-012, CNT-014, CNT-021, STK-017, STK-018

For each task:
1. Re-verify against current code. If already fixed: set `Status: fixed` with a `## Resolution` saying where/when. If wrong or unfixable: leave open and add `## Not fixed` with the reason.
2. Fix the root cause with the smallest diff; group tasks sharing a cause.
3. Add offline Vitest tests where the rules require (money, stock, status, pagination params, validation).
4. New migrations only as new files in `supabase/migrations/`; NEVER run against any remote/hosted database; do not use any Supabase MCP tool.
5. Update each task's Status + `## Resolution` and the notes file `docs/tests/admin-panel/notes/C-fix-notes.md` (fixed / open + reason, Blocked / Assumptions / Not verified, tests added by name, migrations added, real command output).
6. Small commits: `fix(<scope>): <what> (<IDs>)`.

Before finishing run `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants`; fix failures. No `as any`, `@ts-ignore`, skipped/deleted tests. Do not touch `.env`.
