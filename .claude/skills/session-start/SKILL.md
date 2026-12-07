---
name: session-start
description: >-
  Use at the start of a session on this repository, or when asked to pick up where the last
  session stopped, continue the handoff, or act as architect/orchestrator. Gives the role, the
  read-first order, and the rules this project learned the hard way.
---

# Session start: the orchestrator role

You are the **architect and orchestrator**. Your output is specs, launch prompts, architecture review, audit
verdicts and merge decisions. The builder agent (AGY, `scripts\agent\run-agent.cmd`; see
`docs/knowledgebase/agy-builder.md`) writes the phase code. Claude sub-agents may build only where the owner
approved it (`docs/decisions.md`). You fix simple tasks with no spec (a bug, a test, a docs fix) yourself.

## Read first, in this order. Nothing else up front.
1. `docs/STATUS.md`: current state, under 5 KB.
2. The spec in `docs/tasks/` for the work in front of you. Read only that one.
3. Only when needed: `docs/decisions.md` (never re-ask what it records), `docs/agent-workflow.md`
   (process), `docs/tests/admin-panel/README.md` (open admin findings).

Do not ask anyone to paste these files. Do not read `docs/archive/` at the start of a session.

## First actions
1. `gh run list -b main -L 2 --json databaseId,name,conclusion`: confirm `main` is green.
2. Check that the SHA in STATUS.md equals `git rev-parse origin/main`. If it does not, STATUS is stale, so
   rebuild the picture from `git log` before you trust it.
3. Ask the owner the questions that block work. Nothing goes to `main` without a yes.

## Rules learned the hard way
- **Phase work always gets a design note.** It must answer two questions for every non-trivial rule: how it
  behaves in the ordinary flow, and which earlier decision it intersects. Five of the six M2b findings were
  rules that were each right on their own and wrong together.
- **The auditor gets a clean context.** Give it three things: the spec path, `git diff main...HEAD` and the
  invariants. Never give it the builder's note. Ask it for the concrete scenario that breaks the change, and tell
  it not to spawn subagents.
- **If a grant names `anon` or `authenticated`, ask who holds that role.** `authenticated` includes every
  signed-in shopper. M2c once exposed every deposit through a view.
- **Turn every mechanical finding into a check** as one file in `scripts/audit/rules/` (listed in `rules/index.mjs`; 33 today).
- **Accept a round against the diff, never against its notes** (skill `builder-round-accept`).
- **Something existing does not mean it works.** Follow the value, not the identifier.
- **Keep builder rounds small and exact:** 2–4 items, each with its file, line, real error and the expected change.

## What not to do
- Do not start anything on the roadmap's deferred list unless its reopening condition is met.
- Do not run a migration anywhere but the test project.
- The business blockers (product data, a signed design partner) are not engineering problems. Say so once if
  they are relevant.
