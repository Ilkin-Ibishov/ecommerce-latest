---
name: slice-cycle
description: Gates, hand-off files per role, gap log and definition of done for v1 slices (S0–S16, docs/planning/v1-slices.md) and for every L-tier change (skill dev-cycle). Use when starting, building or closing a slice or an L change, when a business gap appears mid-build, or to see who does what.
---

# The slice cycle

v1 is built as vertical slices, in the order of `docs/planning/v1-slices.md`. One slice is in build at a time;
the BA may write the next slice's spec while the current one builds. This adds the BA, QA, the gap log and two
owner gates to the pipeline in `docs/agent-workflow.md`; it does not replace it.

## Roles
| Role | Who | Owns |
|---|---|---|
| PM | the main session | slice order, the only channel to the owner, batching owner questions |
| BA | agent `ba` | the bible, the slice spec, rulings on gaps |
| Architect | agent `architect` | the design note and the API contract |
| QA | agent `qa` | test plan, red tests, evidence |
| Builder | a sub-agent (`docs/decisions.md` names the models) | code and the notes file |
| Auditor | agent `auditor` | adversarial review of the diff, money, stock, SQL and auth slices |
| Money reviewer | agent `money-reviewer` | the stock, cost and money hunks of a money or stock slice |

Backend and frontend are one builder by default. Split them only after G2, when the contract is fixed.

## Gates: each one ends with a file
| Gate | Output | Passes when |
|---|---|---|
| G0 spec | `docs/tasks/<slice>.md` (BA) | every criterion is testable; owner questions are answered |
| G1 design | `docs/design-notes/<slice>.md` (architect) + `docs/audits/<slice>-qa.md` (QA) | **the owner says yes** |
| G2 contract | OpenAPI change + codegen, failing tests (QA) | tests fail for the right reason |
| G3 build | code + `docs/audits/<slice>-notes.md` (builder) | typecheck, unit and invariants green, no open blocking gap |
| G4 proof | QA evidence + auditor verdict | every criterion proven or listed as not verified; **owner demo yes** |
| G5 merge | merge, `docs/STATUS.md`, archive per `AGENTS.md` | CI green on the merge |

The PM sends the owner one message per gate at most, with the batched questions.

## Gap log
A business question nobody has answered, found at any gate, goes into the slice's notes file. Code stops on that
point only; the rest of the slice goes on.

```
## Gaps
### G-<slice>-<n>: <one-line question>   status: open | ruled | after-v1
- Found at: <file, test or screen>
- Blocks this slice: yes | no
- Ruling: <bible §, decisions row, or "after v1"> (written by the BA)
```

The BA rules (agent `ba`). A gap is closed only when the ruling is in the bible or the plan's after-v1 list,
never only in chat. If the same kind of mistake comes back twice, make it a check in `scripts/audit/rules/`,
a test or a line in a skill.

## Definition of done (a slice)
- Every acceptance criterion has a passing test or a screenshot, or is named under **Not verified**.
- Money and stock criteria have database tests in `supabase/tests`.
- New rules are in the bible in the same PR; no gap is left open.
- The notes file has Blocked / Assumptions / Not verified, as `AGENTS.md` requires.
- The owner saw the demo and said yes.

## Keep it light
Roles are the same model with a clean context and a checklist. A role earns its place only by the file it
hands on. A slice costs roughly 0.5–0.7M tokens (estimate), so do not add roles, and do not spawn a role whose
file the slice does not need (a docs-only slice needs no QA plan).
