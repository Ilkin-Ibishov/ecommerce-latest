# Admin fix round A — security and errors

Branch: `claude/admin-fix-a-security-and-errors` (already checked out; commit here, never on main).

Read first: `AGENTS.md`, and the "Rules for every round" section of `docs/archive/admin-panel/FIX-PLAN.md`.
Task files: `docs/tests/admin-panel/<ID>-*.md`. Read each task file yourself.

Tasks: API-002 (critical), API-006, SHL-004, CNT-020, CNT-009, CNT-008, API-010, CAT-012, CAT-026, STK-015, CAT-024, API-011

For each task:
1. Re-verify against current code. If already fixed: set `Status: fixed` with a `## Resolution` saying where/when. If wrong or unfixable: leave open and add `## Not fixed` with the reason.
2. Fix the root cause with the smallest diff; group tasks sharing a cause.
3. Add offline Vitest tests where the rules require (money, stock, status, pagination params, validation).
4. New migrations only as new files in `supabase/migrations/`; NEVER run against any remote/hosted database.
5. Update each task's Status + `## Resolution` and the notes file `docs/tests/admin-panel/notes/A-fix-notes.md` (fixed / open + reason, Blocked / Assumptions / Not verified, tests added by name, migrations added, real command output).
6. Small commits: `fix(<scope>): <what> (<IDs>)`.

Before finishing run `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants`; fix failures. No `as any`, `@ts-ignore`, skipped/deleted tests. Do not touch `.env`.
