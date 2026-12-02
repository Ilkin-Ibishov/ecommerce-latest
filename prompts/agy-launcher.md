# Launcher fix: default model, effort, and MCP block

Four items, each an exact edit. Nothing else changes. Work on the branch `fix/agy-launcher`, which
is already checked out. Do not push, do not touch `main`, do not create another branch.

## Rules for this round

- Change only the files named below. Run no test tier, typecheck, lint, Docker or database command.
- Do not start any agent or subagent. Never call an MCP tool.
- Never run `agy mcp list` (it prints an API key). Never open anything under `%USERPROFILE%\.gemini`
  or `%LOCALAPPDATA%\agy` except running `agy.exe` itself.
- Do not read, create or commit `.env` files, credentials or secrets.
- Keep each file's existing line endings (`run-agent.cmd` uses CRLF).
- Write no notes file and paste no command output anywhere. The reviewer checks the diff.
- If any current text differs from the text quoted below, stop and report without editing.
- Commit each item separately, staging only its named files.

## 1. Create `scripts/agent/agy-deny-mcp.json` (new file)

Exact content: one line, then a single LF newline:

    {"permissions":{"deny":["mcp(*)"]}}

Commit: `fix(agent): add MCP deny settings for AGY`

## 2. `scripts/agent/run-agent.cmd`: default model and effort

Line 14 currently reads:

    if "%MODEL%"=="" set MODEL=gemini-3.8-flash-high

Change it to:

    if "%MODEL%"=="" set MODEL=gemini-4-hydrogen-high

Line 15 currently reads:

    if "%EFFORT%"=="" set EFFORT=high

Change it to:

    if "%EFFORT%"=="" set EFFORT=none

Effort `none` already means no `--effort` flag (lines 35-37). Leave how arguments 2 and 3 are read alone.

Commit: `fix(agent): default to gemini-4-hydrogen-high with effort none`

## 3. `scripts/agent/run-agent.cmd`: missing-file check and MCP block

(a) Insert the following block after line 25, which is the closing `)` of the prompt-file check.
Put it before the blank line that precedes `if not exist ".agent-runs"`:

    if not exist "%~dp0agy-deny-mcp.json" (
      echo ERROR: MCP deny settings not found: %~dp0agy-deny-mcp.json
      exit /b 1
    )

This check must run before `agy.exe` is started, and the script must exit with code 1.

(b) Line 39 is the `"%AGY%" -p ...` line. It currently contains
`--mode accept-edits --dangerously-skip-permissions`. Insert this text between them, with one space
on each side:

    --settings "%~dp0agy-deny-mcp.json"

Use the `%~dp0` form, not a hardcoded path. Change nothing else on that line.

Commit: `fix(agent): block MCP tools in the AGY launcher`

## 4. `docs/agent-workflow.md`: section "The builder (AGY CLI)"

(a) In the bullet "Models change without the program changing", replace the sentence
`The wrapper's default model is out of date.` with:

    The wrapper's default is `gemini-4-hydrogen-high` with effort `none` (2026-12-02).

Keep the following sentence, "The cost and quota of the new family were not checked."

(b) In the bullet "Block MCP tools on every run", replace the sentence
`Until the wrapper has this setting, use a copy that does.` with:

    `run-agent.cmd` passes this setting on every run.

Keep the rest of that bullet unchanged. Edit no other line in this file.

Commit: `docs(agent): update builder defaults and MCP block in agent-workflow`

## Done

Run `git status` and `git log --oneline origin/main..HEAD`, then report the branch, the commit
hashes and the file list. Report no test results.
