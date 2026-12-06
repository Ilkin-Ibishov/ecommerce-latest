# fix/agy-launcher notes

## What changed
`scripts/agent/run-agent.cmd` had two out-of-date defaults and no MCP block.

- Default model `gemini-3.8-flash-high` -> `gemini-4-hydrogen-high`, default effort `high` -> `none`.
  Gemini effort is part of the model name; `none` adds no `--effort` flag.
- New check before any `agy.exe` start: if `scripts\agent\agy-deny-mcp.json` is missing, print an
  error and `exit /b 1`.
- The `agy` line now passes `--settings "%~dp0agy-deny-mcp.json"`.
- `scripts/agent/agy-deny-mcp.json` (new): `{"permissions":{"deny":["mcp(*)"]}}`.
- `docs/agent-workflow.md`: the default-model sentence and the "use a copy" sentence now match the code.
- `prompts/agy-launcher.md` (the AGY prompt) and `prompts/INDEX.md` (regenerated).

Builder run: AGY made the four code and docs commits from `prompts/agy-launcher.md`. The first
run stopped because the branch name did not match the prompt. I had renamed the branch and rerun.

## Tests
None added, changed, renamed or moved. No check was added, so there is no break-once proof.

## Commits
- `bce68c1` docs(prompts): add AGY prompt for the launcher fix (reviewer)
- `aba0213` fix(agent): add MCP deny settings for AGY (AGY)
- `8e6b64a` fix(agent): default to gemini-4-hydrogen-high with effort none (AGY)
- `c3866e1` fix(agent): block MCP tools in the AGY launcher (AGY)
- `c490109` docs(agent): update builder defaults and MCP block in agent-workflow (AGY)

## Command output (trimmed)

Diff against origin/main:
```
 docs/agent-workflow.md          |  4 +-
 prompts/INDEX.md                |  3 +-
 prompts/agy-launcher.md         | 91 +++++++++++++++++++++++++++++++
 scripts/agent/agy-deny-mcp.json |  1 +
 scripts/agent/run-agent.cmd     | 10 +++--
```
Line endings: `run-agent.cmd` is CRLF in the working tree, LF in the index. The other two files are LF.

Missing-file stop (JSON renamed, repo launcher run with the prompt):
```
ERROR: MCP deny settings not found: ...\scripts\agent\agy-deny-mcp.json
exit-code: 1
agy-count-before: 1 after: 1
```
The JSON was restored afterwards and is identical to HEAD. No new log file was created and
`LAST-RUN.done` was unchanged.

Harmless run (repo launcher, no model or effort arguments, so the new defaults):
- Command-line check: names agy-deny-mcp.json and the prompt file: True.
- Log `.agent-runs/harmless-20261202-191858.log`: `OK`. `LAST-RUN.done`: `0|...harmless.md|...`.
- `git status --short` after the run: empty. HEAD unchanged.

Local tiers, one at a time:
- `pnpm install --offline --frozen-lockfile`: `Done in 1m 3.4s using pnpm v10.15.0`
- `pnpm run docs:index:check`: `All indexes current.`
- `pnpm run typecheck`: all projects Done, exit 0.
- `pnpm test:unit`: `Test Files 79 passed (79)`, `Tests 801 passed (801)`, exit 0.
- `pnpm run audit:invariants`: `All invariant checks passed.`, exit 0.

## Blocked / Assumptions / Not verified
- **Not verified: the MCP block.** Per the rules, no MCP tool was called. Whether AGY blocks
  MCP tools with this file is unproven here. The prompt says the setting was tested with an earlier model only.
- **Not verified: the api-integration and env-validation tiers.** They need Supabase and a running
  server; CI runs them. Not run locally.
- **Not verified: AGY's shell-command behaviour.** The deny file covers MCP tools only.
- **Assumption:** the s3a-parallel copy of the launcher has the same logic as the repo file apart
  from the `--settings` line, as the copy was written. The repo file was reviewed directly.
- **Not done, outside this branch:** `docs/STATUS.md` line 39 still says the wrapper uses a model
  AGY no longer lists and does not block MCP tools. The global skill
  `~/.claude/skills/agy-builder-run/SKILL.md` (outside the repo) still names `gemini-3.8-flash-high`
  as the default. Both need updating by the owner or orchestrator.
- **Note:** the prompt is 91 lines, above the 40-80 target.
- **Note:** my first stage A `git switch -c fix/agy-launcher` never ran (the call was refused).
  The branch was renamed from the worktree branch to `fix/agy-launcher` before stage B.
- Nothing was pushed. No PR was opened.
