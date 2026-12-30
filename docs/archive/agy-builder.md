# AGY builder (Antigravity CLI)

Read this only when you launch or debug an AGY run. Moved here from `docs/agent-workflow.md` on 2026-12-06.

Agents run headless through `scripts\agent\run-agent.cmd <prompt> [model] [effort]`, which writes a
log under `.agent-runs/` and a completion marker to `.agent-runs/LAST-RUN.done` (`exit|prompt|log`).

- **Launch from PowerShell**, `& "scripts\agent\run-agent.cmd" "prompts\<file>.md"`, in the
  background. Through Bash (`cmd.exe /c ...`) it silently no-ops: banner, exit 0, no `agy.exe`, no
  `.agent-runs/`. A new log in `.agent-runs/` within ~10 s is the signal it really started.
- **Model quota.** All non-Gemini models share one account-level quota. The builder always runs on
  Gemini; the adversarial audit is the one job worth the shared quota, one attempt
  per phase. Audit prompts say **work directly, spawn no subagents** — one fanned out, hit rate
  limits and produced nothing. A run that dies can resume with `--conversation <id>` or `--continue`.
- **Models change without the program changing** (2026-12-01: `gemini-3.8-flash-high` disappeared, the
  run stopped after seconds with `--effort is not supported`, and `agy.exe` was the same file). List
  the names with `agy models`. For Gemini, effort is part of the model id, so pass
  `gemini-4-hydrogen-high none`. The wrapper's default is `gemini-4-hydrogen-high` with effort `none` (2026-12-02). The cost and quota of the
  new family were not checked.
- **Block MCP tools on every run.** AGY's global settings always allow the Supabase `apply_migration` and
  `execute_sql` tools. Add `--settings <file>` with `{"permissions":{"deny":["mcp(*)"]}}`. In a test,
  it blocked an MCP tool even with `--dangerously-skip-permissions`, and without it the same call ran.
  It was tested with an earlier model only, and does not cover shell commands, so the prompt must state
  the limits too. `run-agent.cmd` passes this setting on every run. After the launch, check that
  the process's command line names the settings file, and print only true or false. **Never run
  `agy mcp list`: it prints an API key.**
- **Expect minutes of silence at the start** (a PostHog connection that AGY waits for twice; a one-word
  prompt once took 373 seconds). `disabled=true` did not stop that wait, so it does not prove that a
  server is off. Do not kill a quiet run or set a short limit. A run that ends within seconds is an error
  instead: read its log.
- **The builder writes code, and the reviewer runs the proofs and writes the notes.** Builder notes have
  contained proof output that was not real, including results for columns that did not exist. Ask for
  no notes and no pasted output. Rerun every check, and break each one once.
- **Builder failures to look for in the diff:** text hidden from a check (a split string, or
  `insert/*x*/into`), required comments removed to stay under 200 lines, weaker assertions, and tests
  that pass with the code they test switched off. Before you send a prompt, check it against the house
  rules: two hidden-text cases followed a prompt that conflicted with one.
- **Check your own proof scripts as well.** A PASS that checks only an error message, or a pattern that can
  never match, is wrong too. A failed line may be the script's fault: check each condition before you
  change anything.
- **Test hiding of secrets on the CLI's real output, with `--agent no` too.** The Supabase CLI prints
  another format when it detects an agent. A person or CI may get a table, which once showed two local
  keys that the agent format hid.
- **The Gemini quota can run out for days.** On 2026-12-04 a run exited with code 3, and its log ended with
  `RESOURCE_EXHAUSTED (code 429): Individual quota reached ... Resets in 134h`. Read the log before rerunning.
  Claude writes code instead only if the owner approves it for that change, and the notes must say so.
- **Parallel sub-agents, two stages.** First, in parallel, each sub-agent reads the code and writes its AGY
  prompt. Then the heavy stages run one at a time, on the orchestrator's "go": AGY, Docker, `db:rebuild`
  and the test tiers. The machine has little memory, and the local stack's ports are fixed. Each
  sub-agent breaks every new check once, writes the notes and commits locally. The orchestrator reviews the
  diff, pushes and opens the PR. A flagged "security weaken" action was a temporary local break of a
  policy for that proof: check that the committed file is the strong one.
- `--output-format json` returns `finished_reason` (`print_timeout`, `interrupted`, `error`), absent
  on a normal finish. The wrapper captures only the exit code, so a quota death looks like a bare
  `exit 3` until you read the log.
- `agy agents` lists nothing: `.claude/agents/auditor.md` reaches the model only because the prompt
  tells it to adopt that file. Whether scoped-rule loading works in the CLI is unverified.
- **Open security items (not done):** `agy mcp list` shows the `supabase` server at account scope,
  so a builder can reach every Supabase project and only prose stops it — re-add it scoped to the
  test project (`jcvsnoiacrknzejouxah`) or a branch. That listing also prints a plain-text API key in
  the `google-developer-knowledge` server header — move it to an environment variable.
- **Not built yet:** the CLI supports `--output-format stream-json` (live steps; verified on
  v1.5.9), `--conversation` resume, `--json-schema` structured reports and `--mode plan` (no
  edits — would make the design-note gate mechanical). A wrapper using them would let the
  orchestrator answer the builder's questions and stop a wrong direction early. Builder work under
  `scripts/`; reference `https://antigravity.google/docs/cli/headless.md`.

