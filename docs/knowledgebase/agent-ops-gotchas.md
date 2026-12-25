# Agent operational gotchas

Tool, git, CI, test and environment traps that cost a session real time. Read this when a command, CI run, test or
sub-agent behaves oddly, not up front.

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
- Failing or flaky tests: skill `flake-triage`. Locale assertions: skill `locale-key-add`. Locator and SPA timing traps:
  "CI and test traps" below.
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

## CI and test traps

### How `integration-e2e` is set up (#17, #19)

- Runs in the `mcr.microsoft.com/playwright:v1.60.0-noble` container. The tag must match
  `@playwright/test` in `pnpm-lock.yaml`; bump both together.
- The API and store dev servers start with `nohup … > /tmp/*.log &`; a bare `&` died in the
  container. The logs print in "Server logs on failure".
- E2E admin specs reuse one session: `tests/e2e/auth.setup.ts` signs in once and saves
  `tests/e2e/.auth/admin.json` (git-ignored, live tokens); specs use
  `test.use({ storageState: ADMIN_STATE })` from `tests/helpers/admin-auth.ts`. A new admin spec
  should do the same rather than sign in per test. CI runs 3 Playwright workers.
- Runs queue on one concurrency group because every run shares the one test project.

### Unchecked Supabase client errors

The most common bug pattern in this codebase, found in at least three unrelated places:

```ts
const { data } = await supabase.from(...).select(...);
// data is null on error — the error itself is never inspected
```

A failing query (missing column, bad filter, RLS denial) returns `data: null` and the code falls
through to an "empty" or "not found" branch. The whole storefront listing once rendered empty this
way, from a 400 on a missing `original_price` column, with no visible error. When a page or test
behaves as if there is no data, check what the query actually returns (`curl` the REST endpoint, or
destructure `error`) before believing the data is absent.

### Playwright and wouter (SPA) routing

`page.waitForLoadState("networkidle")` does nothing useful after a client-side route change: wouter
swaps routes with `history.pushState`, so Playwright's navigation tracking never resets and the wait
resolves at once. (It also never settles on pages with persistent connections.) Wait for an element
that only renders once the new route's data has loaded.

### Locators

- **A wait that something else can satisfy is not a wait.** The admin Inventory block in
  `admin-panel.spec.ts` was green for months by accident: its `beforeEach` waited for
  `getByText("Out of Stock")`, which a filter chip renders during loading as well as the summary
  card after it. A slow runner exposed it (fixed in `bf9e7bc` with a `data-testid` on the loaded
  grid). Prefer a testid on the loaded container to a word that appears in it.
- **Suspect a test that only ever passed quickly.** Timing did not break that test; it revealed it.
- **Chips, badges, filters and headings reuse dictionary strings by design**, and `getByText`
  matches substrings, so page-wide text locators get less reliable as the dictionary grows.
- A file that has only ever run against empty pages is a liability. When real data finally
  renders, a wave of strict-mode violations is progress: scope the locator (a container, a
  `.filter({ hasText })`) rather than rethinking the test.

### Test data on the test project

`goods-receipts-post-route.integration.test.ts` leaves a permanent product/variant on every run
that posts a receipt: `stock_movements` is append-only, so nothing can delete a variant a movement
points to. The test gives the product a translation so the orphans do not break storefront pages.
Do not "fix" this by weakening the ledger's append-only invariant.

## Removed folders

Deleted on 2026-12-06 and kept under commit `e652571` (the last `main` that had them): `prompts/`, `docs/archive/prompts/` and
   `docs/archive/status/` (superseded handoffs). `.kiro/` and `ltm/` were removed on 2026-11-18 (`ad17c6d`). Recover
   them with `git show 9d885f7:.kiro/specs/<name>/requirements.md`.
