---
name: fix-fast
description: The S tier of skill dev-cycle - lightweight workflow for small bug fixes, test fixes, QA findings, or copy/i18n patches that have no spec in docs/tasks/. Use instead of the heavy slice-cycle pipeline to save context and tokens.
---

# Fast Fix Workflow

For isolated bug fixes or test fixes without a spec in `docs/tasks/`:

1. Read only the issue/error and grep target symbols (skip `docs/archive/`).
2. Follow scoped rules once:
   - UI (`artifacts/store/`): `t()` keys in `az`/`en`/`ru` (`locale-key-add`), `src/components/ui/`, `modern-web-guidance` search first.
   - API (`artifacts/api-server/`): Express 5 rules, `@workspace/api-zod` `.safeParse()`, `sendDbError` / `sendInternalError`.
   - DB (`supabase/`): `supabase/AGENTS.md` (loads by itself there; identifiers via subagent `schema-verifier`).
3. Iterate with targeted tests: `pnpm exec vitest --run --pool=threads --maxWorkers=2 <test-file>`.
4. Run `pnpm run preflight` before pushing, and fill the PR template's tier line and S gates (skill `dev-cycle`).
   If the fix turns out to touch money, stock, auth or two layers, it is M: say so and follow that tier.
