## What changed

## Issue
Closes #

## Tier
Tier: S
<!-- S, M or L, sized by skill dev-cycle (.claude/skills/dev-cycle/SKILL.md). CI (pr-tier) checks this line, the
minimum the changed paths call for, and that every gate of your tier and the tiers below it is ticked. A gate that
does not apply stays in the list with "N/A: <why>". Add "Tier override: <why>" only when CI's minimum is wrong. -->

## Gates
### S
- [ ] A test that failed before the change passes now (copy, style or docs: tick it and write why none)
- [ ] Self-review as `senior-dev`: no copied logic, existing helpers reused, one rule in one place (DRY, SOLID)
- [ ] UI: `az`, `ru`, `en` keys; real screenshots at 360 px and desktop; main design canvas updated
- [ ] A changed business rule, flow or owner decision is updated in `docs/rules/` or `docs/decisions.md` in this PR
- [ ] `pnpm run preflight` and `pnpm run verify` green on the final diff

### M
- [ ] Acceptance criteria with journeys and cases (`.claude/skills/dev-cycle/cases.md`) were in the issue before code
- [ ] Each criterion has a passing test, or is listed under Not verified below
- [ ] Independent review in a fresh session (`senior-dev` + affected personas, `ux-designer` if UI, `auditor` if logic): verdict linked
- [ ] `money-reviewer` / `security-reviewer` PASS when the diff triggers them: verdict linked
- [ ] Deploy note filled in below

### L
- [ ] `product-owner` scope, spec and design note approved by the owner before code: links
- [ ] `qa` test plan and red tests committed before the code
- [ ] `auditor`, `security-reviewer` and `qa` evidence in separate sessions; `ux-designer` and all affected personas: verdicts linked
- [ ] The owner saw the demo and said yes
- [ ] Spec, notes and audits archived (skill `docs-archive`)

## Reviews
<!-- Links to the verdict comments, one per persona. -->

## Deploy note
<!-- Migration? API change that needs the manual test API deploy (docs/knowledgebase/test-deployment.md)? New env
var, per-shop setting default, or a step for the owner? Write "none" when there is none. -->

## Tests run

## Not verified
