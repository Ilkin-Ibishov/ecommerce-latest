# How work runs here

Durable process, not status. `docs/STATUS.md` says what is true today and is rewritten every
session; this file says how the project is worked and changes rarely. One fact lives in one place:
where another file owns a topic, this file points to it instead of repeating it.

## Where things are

1. `AGENTS.md` — house rules for every agent session. Scoped `AGENTS.md` in `artifacts/api-server/`,
   `artifacts/store/` and `supabase/`
2. `docs/tasks/` — specs, architect-owned. Agents read, never edit
3. `docs/design-notes/` — the implementer's proposals, written before code
4. `docs/audits/` — every review and every agent's own notes, in order
5. `docs/archive/{tasks,design-notes,audits,prompts,planning}/` — the same kinds of file for
   merged phases; `docs/archive/status/` holds superseded handoffs. `.ignore` keeps them out of project-wide search so a grep returns live guidance
   only; search them by path (`rg term docs/archive`) or start from their `INDEX.md`. When a phase
   merges, `git mv` its spec, design note, audits and prompts there in one commit and run
   `pnpm run docs:index`
6. `.claude/skills/` — `session-start` (the orchestrator's role and the rules this project learned
   the hard way), `testing-tiers`, `e2e-diagnose`, `locale-key-add`, `inventory-domain` and others
7. `docs/knowledgebase/` — operational facts not tied to one phase: Supabase projects and what the
   harness blocks on them, CI/E2E gotchas, Windows local-dev quirks. Index in its `README.md`

`.kiro/` and `ltm/` were removed on 2026-11-18 (`ad17c6d`). Recover a Kiro spec with
`git show 9d885f7:.kiro/specs/<name>/requirements.md`, a steering file with
`git show 4b59f51:.kiro/steering/<name>.md`, the LTM tool with `git show 506ebe4:ltm/bin/ltm.py`.
Do not reinstate the hook — AGENTS.md forbids external pre-invocation hooks.

## The pipeline

Spec → design note → architecture review → implement → adversarial audit → verdict → fix → merge.
The design note is written and reviewed **before** any code. The rules for each step — the design
note's two questions, how to brief the auditor, accepting a round against the diff — are in the
`session-start` skill and `builder-round-accept`.

`scripts/audit/check-invariants.mjs` encodes architectural invariants as checks and runs in CI.
Every audit finding that can be expressed mechanically should become one (skill
`invariant-from-finding`).

## Sub-agent model tiering & token discipline

Learned on 2026-12-06 after five parallel `High` builders plus five full-diff auditors exhausted
quota mid-wave and multiplied token spend through restarts and quadratic context growth:

- **Default builder model is `flash`, never `inherit` (`High`).** Use `flash` for routine UI,
  CRUD, validation, test, docs, and finisher rounds. Reserve `pro` (or heavier models) strictly
  for SQL migrations, stock-ledger/money logic, auth/security changes, and adversarial audits.
- **Keep rounds small and concurrency bounded.** At most **2–3 focused sub-agents** in parallel
  (never five heavy models at once), with **2–4 related tasks** per round so turns stay short and
  finish cleanly without quota-induced restarts.
- **Read slices, not whole catalogs.** Never load entire multi-thousand-line files
  (`supabase/schema.snapshot.txt`, `remote_schema.sql`) into a sub-agent context — grep for the
  table/function and read only the matching line range.
- **Run targeted tests during iteration; run the full suite once.** While coding, run only the
  touched test files (`pnpm exec vitest run --project store-unit <file>`). Run full
  `pnpm test:unit -- --maxWorkers=2` once at final verification (or once on the integrated branch).
- **Audit selectively.** Spawn a clean-context adversarial auditor for **money, stock ledger,
  auth/security, and SQL migrations**. For Medium/Low UX, i18n, and a11y rounds, a direct
  coordinator diff check is sufficient.

## The builder (AGY CLI)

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

## Operational notes

- **A stuck-looking builder is often not stuck.** One logged ~65 identical "waiting for typecheck"
  lines for 25 minutes and then finished cleanly. Read `.agent-runs/LAST-RUN.done` and the branch's
  commits before concluding anything.
- **The builder pushes at the end even when the prompt says "Do not push".** Check
  `origin/<branch>` before trusting your local view.
- **A force-push and `Stop-Process` on another process are refused** by the permission classifier
  until the owner approves in chat. Workaround for a rebase: push the rebased history to a **new**
  branch, run CI there, force-push the canonical branch after the owner's yes.
- **`git -C <other-worktree> rebase origin/main` is allowed** (`reset --hard` is not).
- **`sed` and `perl` are unreliable here for non-ASCII text and regex metacharacters** — several
  attempts silently matched nothing while reporting success. Use a short Node script that finds the
  line by an ASCII anchor and prints before and after.
- **CI triggers itself on a push to `main`.** Check that run too — merging is not the end.
- **`integration-e2e` runs one at a time** (concurrency group `supabase-test-project`), and
  GitHub keeps only one *pending* run per group: a newer queued run cancels the older pending one.
  After several merges or pushes in a row, check `main`'s latest run and rerun it if cancelled.
- **A session in a worktree cannot write another worktree's files** (a hook refuses). For a
  second branch, `git switch -c <branch> origin/main` in the same worktree with a clean tree.
- **`git revert -q <sha>` once made no commit and printed nothing**, and the `--amend` that
  followed rewrote the previous commit's message instead. Check `git log -1` before amending.
- **Read-only audit sub-agents are worth it** (clean context, own worktree, 60–130 s each). Check
  their top findings against the code before repeating them.
- **A network outage kills builders and sub-agents alike** (2026-11-18: DNS failure, AGY exit 3 with
  `AGY_ERROR … no such host`). Committed work survives. Resume a builder with a short
  `prompts/<x>-resume.md` naming what is committed and what is uncommitted, and a sub-agent with
  `SendMessage` (it keeps its context and worktree).
- **A second working checkout from a worktree session:** `git worktree add <scratchpad path> -b <branch>
  origin/main`. Used for parallel builders and docs branches; run `pnpm install --frozen-lockfile`
  there first. A temp-folder worktree does not outlive the session — push its branch.
- **Some database calls are declined by the permission check**, not by the owner (2026-11-18: a
  rolled-back `execute_sql` dry-run, an `apply_migration` with `DROP TRIGGER`). Stop and ask the
  owner; record in the notes exactly what was and was not applied.
- **The CI queue keeps one pending run** per concurrency group; a newer push cancels an older
  *pending* `integration-e2e`. Rerun it once the queue is empty (`gh run rerun <id>`). Checks on a
  new PR can start minutes after it opens — wait for the run, not for `gh pr checks`.
- **The mocked route tests (`tests/admin-users.test.ts` and similar) run locally** with dummy env
  values for `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` and a 32-character
  `SESSION_SECRET`: `pnpm exec vitest --run --project api-integration <file>`. The api-server
  `tsconfig` excludes `tests/`, so typecheck never sees test files.
- **GitHub deletes a PR's head branch on merge** (repository setting). The local branch stays when
  it is checked out in a worktree; delete it when that worktree goes.
- **Builder-written tests have been wrong more often than builder code**: random-id `users` rows
  (`users.id → auth.users`), invented columns, assertions that pass vacuously on a shared database
  with 55 admins, E2E text the dictionaries do not contain. Read every new test at acceptance.
- **A test asserting an exact delta of a global count** (inbox count, low-stock count) goes in
  `artifacts/api-server/tests/serial/`: parallel test files place orders and move the count.
- **After a merge that adds a workspace package** (e.g. `@workspace/order-pricing`), run
  `pnpm install --frozen-lockfile` in every worktree before trusting a typecheck failure.
- **Playwright component tests leave `artifacts/store/playwright/.cache/`**, which
  `audit:invariants` scans: delete it before running the invariants locally.
- **Line endings are LF by `.gitattributes`** (#43). If a sub-agent's small edit shows as a
  whole-file diff, compare with `git diff --ignore-cr-at-eol` before reading it.
- **Claude sub-agents as builders** (owner's instruction, 2026-11-28): Sonnet built two fix rounds
  well at ~150k tokens each; Haiku suits mechanical work and stopped correctly on a judgement item.
  Put "no new `as any`" and "never show server text" in the prompt — both came back once otherwise.
- E2E failures: skill `e2e-diagnose`. Locale assertions: skill `locale-key-add`. Locator and SPA
  timing traps: `docs/knowledgebase/ci-testing-gotchas.md`.
- **Supabase CLI v3 (pinned on #51)** targets the local database unless `--remote` is given, and
  `--yes` confirms hosted changes. Read `--help` for the pinned version; most examples online are for
  v2. Write the project ref in `--remote=<ref>`, run `db push --dry-run` first, and go on only if it
  lists exactly what you expect. The owner logs in and approves each hosted change; run
  `supabase logout` when done. "production" in its output is a Supabase label; check the ref.
- **Windows reserves blocks of TCP ports from 49152 up**, and they can include Supabase's default
  5432x. "Access forbidden" on a port means this
  (`netsh interface ipv4 show excludedportrange protocol=tcp`). #51 uses 4432x.
- **A green check proves nothing until it has failed once.** Before relying on a check, break what it
  guards. On #51 the invariant checker missed 5 of 8 bad statements in generated SQL, and some tests
  skip, rather than fail, when their file is missing. Compare each test's status, not only totals.
- **A TypeScript copy of a database function does not test the function.** On #51 three merged fixes
  were missing from the test project while CI was green.
- **Never call a change lossless, safe or done beyond what was checked.** Say what was compared and
  what was not; the owner approves on the strength of it.
- **Keep large output out of the context.** Write long query results, documentation and logs to a
  file and read a summary; put a limit on every query. One phase per session, then hand off.

## Branches

Trunk-based: `main` plus short-lived PR branches named `<type>/<scope>`. No `develop`, no release
branches. Since 2026-11-28 GitHub enforces the rules that were only written down before:

- **Ruleset `main`**: changes arrive only through a PR, merged as a merge commit, with `invariants`,
  `unit` and `integration-e2e` green. No force-push, no deletion. Repository admins may bypass on a
  PR only (a cancelled `integration-e2e` run, a Supabase quota outage) — say why in the PR.
- **Automatically delete head branches** is on; squash and rebase merges are off.
- **Audit and prompt notes merge with their phase branch** (or a docs PR); design notes get their
  own PR as soon as they are written. Side branches that never merge are how records got lost.
- **A record that must outlive its branch gets a tag** `archive/<name>` before the branch goes.
- **A session that ends merged removes its worktree and local branch.** A worktree that is the
  `cwd` of an unarchived Claude session belongs to that session: archive the session first.
- **Windows leaves the folder behind** after `git worktree remove` (pnpm junctions). Delete it with
  `cmd /c rmdir /s /q <dir>`, which does not follow junctions.

Cleanups: 2026-11-18 (51 remote branches to 4) and 2026-11-28 (~70 local branches, 20 worktrees,
23 orphan folders). The second found `fix/otp-bypass-production` 286 commits behind with no PR —
a production security fix forgotten on a "keep" list; it merged as #45. A branch kept for later
needs a PR the same day, or it is forgotten.

The 2026-11-28 cleanup deleted local branches that were the last copy of their commits (`chore/*`,
`design/*`, some `docs/handoff-*`) with only three archive tags. Recovered on 2026-11-30: 18 local,
unpushed tags `rescue/2026-11-28/<sha>` in the owner's clone. "The feature is on `main`" does not
prove a branch is redundant; check `git cherry origin/main <branch>` and tag what it lists.

Left on 2026-11-28, deliberately: `docs/messaging-specs` (PR #37); five worktrees of unarchived
sessions (`busy-stonebraker-47d34b` holds an uncommitted edit to an applied migration, which must
not be committed as is); their local branches.
