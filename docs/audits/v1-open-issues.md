# v1 open issues: the sort

Every GitHub issue the v1 slices left open on 2026-12-14, sorted into "fix in v1" and "after v1" by Claude under
Ilkin's delegation (2026-12-13 20:55). v1 means bugs, gaps against Ilkin's rules and safety holes.

## Fixed in v1

| Issue | What | Where |
|---|---|---|
| #331 | An owner could insert a product from the browser and skip the plan limit | PR #360 |
| #340 | Copying a gift box made a plain product without parts | PR #360 |
| #335 | A till line tagged with an old bundle skipped the seller's discount limit | PR #359 (the API refuses such lines) |
| #355 | Flaky gift box line edit test in the full unit run | PR #358 |
| #343 | Flaky observability test | Already fixed on main with #338; closed |
| #349 | Exchange with no money out needs no approval (rules §5) | The exchange PR, `docs/rules/05-counter.md` |
| #353 | Margin report: a returned service line stays in revenue | After S8 merges (S8 owns the margin report) |

## After v1

| Issue | Why it waits |
|---|---|
| #341 | Removing the rest of the old bundles code means deleting their tests; nothing can sell them now (#335) |
| #342 | A few qəpik per gift box batch; the fix is in the core cost trigger, too risky for the last night |
| #350, #351, #352, #354 | S11 follow-ups marked after v1 in its notes |
| #317 | Fails only locally beside other stock tests; CI is green |
| #319 | Component tests build no Tailwind; fixing it may change their assertions |

## For Ilkin

| Issue | Why |
|---|---|
| #320 | The focus ring changes how the shop looks, so it is his call |
| #135 | Needs GitHub secrets for the purge job; secrets are his |
