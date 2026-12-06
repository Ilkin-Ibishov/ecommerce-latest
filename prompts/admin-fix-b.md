# Admin fix round B — pagination and search

Branch: `claude/admin-fix-b-pagination-and-search` (already checked out; commit here, never on main). Round A (security) is already committed below this branch.

Read first: `AGENTS.md`, and the "Rules for every round" section of `docs/archive/admin-panel/FIX-PLAN.md`.
Task files: `docs/tests/admin-panel/<ID>-*.md` or `docs/archive/admin-panel/<ID>-*.md`. Read each yourself.

Tasks: SHL-001, API-001, CAT-019, CAT-009, CAT-010, CAT-020, CAT-028, ORD-013, ORD-014, STK-011, CNT-010

For each task:
1. Re-verify against current code. If already fixed: set `Status: fixed` with a `## Resolution` saying where/when. If wrong or unfixable: leave open and add `## Not fixed` with the reason.
2. Fix the root cause with the smallest diff; group tasks sharing a cause.
3. Add offline Vitest tests where the rules require (money, stock, status, pagination params, validation).
4. New migrations only as new files in `supabase/migrations/`; NEVER run against any remote/hosted database.
5. Update each task's Status + `## Resolution` and the notes file `docs/tests/admin-panel/notes/B-fix-notes.md` (fixed / open + reason, Blocked / Assumptions / Not verified, tests added by name, migrations added, real command output).
6. Small commits: `fix(<scope>): <what> (<IDs>)`.

Before finishing run `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants`; fix failures. No `as any`, `@ts-ignore`, skipped/deleted tests. Do not touch `.env`.
