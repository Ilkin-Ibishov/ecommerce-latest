---
name: handoff-close
description: >-
  Use when ending a session on this repository, writing a handoff, or updating docs/STATUS.md —
  the close-out that keeps STATUS.md under 5 KB and puts the handoff where the next session will
  find it. Also use when asked to wrap up, write the status, or hand off to a new session.
---

# Closing a session

`docs/STATUS.md` is **current state only**, under 5 KB (`pnpm run docs:size`). This is the
procedure.

## The close-out, in one commit

1. **Rewrite `docs/STATUS.md`** in place. Start from `pnpm run status:facts` (main SHA, CI runs on it, open branches,
   newest migration), then add the CI runs
   that prove it, what is in flight (or that nothing is), and what to do first. Keep it under 5 KB. Do not
   archive the old block: git history keeps it.
2. **A new owner decision** goes as one row in `docs/decisions.md`, not into STATUS.md.
3. **A merged phase:** `git mv` its spec, design note and audits to `docs/archive/` and delete its prompts.
4. **Keep current** in STATUS.md: the open-branch table, the waiting-on-the-owner list, the open
   defects, the business blockers. Update them in place; never append a second copy.
5. **Durable process goes to `docs/agent-workflow.md`**, never into STATUS.md. A lesson worth
   keeping after this session is archived is process, not status. A tool or environment trap goes to
   `docs/knowledgebase/agent-ops-gotchas.md`.
6. **Get it onto `main` the same day**, through its own PR (never a direct commit). A handoff that
   is not on `main` gets lost: one sat unmerged on its own branch and the next session nearly
   started from a session-old STATUS.md.

## What the next session must be able to do without asking

- Confirm `main` is green from the run ids you wrote down.
- See every open branch with its tip and why it is not merged.
- See every question that blocks work, in the order they block it.
- Know that nothing is running — or exactly what is, and where its log is.

What must be in a notes file rather than in chat: skill `builder-round-accept`, item 9.
