# Admin panel findings — open

These are the open findings from the 2026-12-05 audit of the shop admin panel. When a fix lands, set `Status: fixed`, add `## Resolution`, `git mv` the file to `docs/archive/admin-panel/` and delete its row here, all in the same commit. `pnpm run docs:index` fails if a task here is not open or the table does not match the files.

**1 open**: `API-014` (partly done in Round F, see its Progress section). 122 fixed ones, the fix notes and the round rules are in `docs/archive/admin-panel/` (`FIX-PLAN.md`). A task with `## Progress` is partly done, so read that section first.

Prefixes: `CAT` catalog · `ORD` orders and sales · `STK` purchasing and stock · `CNT` content, settings, users · `SHL` shell and shared components · `API` admin API cross-cutting. File template: [TEMPLATE.md](TEMPLATE.md).

`API-014` (OpenAPI drift) goes last.

| ID | Severity | Type | Title |
|---|---|---|---|
| [API-014](API-014-openapi-spec-drift.md) | low | design | OpenAPI spec covers half the admin API and disagrees with what it does cover |
