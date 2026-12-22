---
name: docs-archive
description: "Moves the docs of merged work (spec, design note, audits, notes) to docs/archive/ and keeps the docs:size budget. Use when a phase, slice or epic merges into main, when pnpm run docs:size fails or is close to its limit, or when a new doc does not fit."
---

# Archiving finished docs

`pnpm run docs:size` caps non-archive Markdown at 350 KB in total, `AGENTS.md` and `docs/STATUS.md` at 5 KB, other
`AGENTS.md` at 4 KB and each skill or agent file at 7 KB (`scripts/docs/check-size.mjs`). Never raise a budget
without the owner's yes: archive what is finished instead. A feature branch counts its own new docs too, so it
can be over the limit while `main` is not; check both before you add a doc.

```bash
pnpm run docs:size
git ls-files '*.md' | grep -v '^docs/archive/' | xargs wc -c | sort -n | tail -15
```

## What may move

Work is finished when its PR into `main` is merged (`gh api repos/Ilkin-Ibishov/ecommerce-latest/pulls/<n>` shows
`merged_at`). Move its files in `docs/tasks/`, `docs/design-notes/` and `docs/audits/`. Never move:
`docs/decisions.md`, `docs/rules/`, `docs/knowledgebase/`, `docs/STATUS.md`, a spec still marked active for
work not merged, or the docs of a feature branch before that branch reaches `main`. An open gap or finding in a
finished doc stays tracked by its GitHub issue; name the issue in the PR.

## How

1. `git mv` each file to the same name under `docs/archive/<tasks|design-notes|audits>/`. Do not edit an archived
   spec (AGENTS.md: specs are the orchestrator's).
2. Find the live references and point them to the new path:
   `grep -rn "<file name>" --exclude-dir=node_modules --exclude-dir=.git . | grep -v '^./docs/archive/'`.
   Archived files keep their old paths; `doc-finder` knows they moved.
3. `pnpm run docs:index`, then `pnpm run docs:size` and `pnpm run docs:index:check`.
4. In the PR: what moved, why it is finished (PR numbers), the bytes freed (`docs:size` before and after).

`.rgignore` hides `docs/archive/` from search, so archived files cost no context until someone asks for them by
path. Git history keeps everything: delete only launch prompts and scratch notes, never an audit or a design note.
