# How work runs here

Durable process, not status. `docs/STATUS.md` says what is true today and is rewritten every
session; this file says how the project is worked and changes rarely. One fact lives in one place:
where another file owns a topic, this file points to it instead of repeating it.

## Where things are

1. `AGENTS.md`: the house rules. `CLAUDE.md` imports it. Scoped `AGENTS.md` files live in `artifacts/api-server/`,
   `artifacts/store/` and `supabase/`.
2. `docs/tasks/`: specs, owned by the architect. `docs/design-notes/`: proposals written before code.
   `docs/audits/`: reviews and agent notes for open work. `docs/tests/admin-panel/`: open admin findings.
3. `docs/decisions.md`: the owner's decisions. `docs/knowledgebase/`: operational facts (index in its `README.md`).
4. `docs/archive/`: merged phases and fixed findings. `.ignore` hides it from search, so search it by path. When a
   phase merges, `git mv` its spec, note and audits there in the same PR and run `pnpm run docs:index`. Delete
   launch prompts once their round merges, because git history keeps them.
5. Deleted on 2026-12-06 and kept under commit `e652571` (the last `main` that had them): `prompts/`, `docs/archive/prompts/` and
   `docs/archive/status/` (superseded handoffs). `.kiro/` and `ltm/` were removed on 2026-11-18 (`ad17c6d`). Recover
   them with `git show 9d885f7:.kiro/specs/<name>/requirements.md`.

## The pipeline

Spec → design note → architecture review → implement → adversarial audit → verdict → fix → merge.
The design note is written and reviewed **before** any code. The rules for each step — the design
note's two questions, how to brief the auditor, accepting a round against the diff — are in the
`session-start` skill and `builder-round-accept`.

`scripts/audit/check-invariants.mjs` runs the invariant checks, one file each in `scripts/audit/rules/`, in CI.
Every audit finding that can be expressed mechanically should become one.

## Sub-agent model tiering & token discipline

`flash` and `pro` are AGY's Gemini tiers (the builder). Claude sub-agents use Haiku for lookups and
mechanical work (`doc-finder`, `schema-verifier`, `ci-triage` pin it) and Sonnet or the main model
for judgement and adversarial audits (`auditor`, `architect` inherit the main model).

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

How to launch it, its quirks and its open security items: `docs/knowledgebase/agy-builder.md`.

## Operational notes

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

- **Before deleting a branch, run `git cherry origin/main <branch>`** and tag any commit it lists
  (`archive/<name>`). "The feature is on `main`" does not prove the branch is redundant. A branch kept for later
  needs a PR the same day, or it gets forgotten (`fix/otp-bypass-production` sat 286 commits behind with no PR).
