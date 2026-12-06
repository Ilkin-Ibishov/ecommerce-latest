# STK-014: "Your Recent Counts" shows every counter's lines and quantities, with edit buttons that staff are not allowed to use

Status: fixed
Severity: medium
Type: business
Area: Stocktake counting (StocktakeCountPage, StocktakeRecentLines, stocktakes API)
Files: artifacts/api-server/src/routes/admin/stocktakes.ts:82, artifacts/store/src/pages/admin/StocktakeCountPage.tsx:45, artifacts/store/src/pages/admin/StocktakeCountPage.tsx:232, artifacts/store/src/components/admin/StocktakeRecentLines.tsx:11, artifacts/store/src/components/admin/StocktakeRecentLines.tsx:26, artifacts/api-server/src/routes/admin/stocktake-lines.ts:102

## Problem
`GET /admin/stocktakes/:id` returns all lines of the stocktake, from every counter, with their counted quantities. The count
page puts all of them under "Your Recent Counts" and offers "Fix Typo" and "Recount" on each. A second counter checking the
same shelf sees the first counter's number before counting — the independent double count that the multi-counter
resolution step relies on is anchored. For staff, the edit and recount buttons on other people's lines always fail with 403.

## Evidence
- API returns every line: `.from("stocktake_lines").select("id, ..., counter_id, counted_quantity, ...").eq("stocktake_id", id)` (stocktakes.ts:82-86), not filtered by `counter_id`.
- Page stores them all: `setLines(data.lines ?? [])` (StocktakeCountPage.tsx:45) and renders them under the heading "Your Recent Counts" (line 232); empty text says "on this device" (StocktakeRecentLines.tsx:11).
- Each row shows `l.counted_quantity` and both action buttons (StocktakeRecentLines.tsx:26-43).
- Server: `if (userRole === "staff" && existingLine.counter_id !== user.id) return 403` (stocktake-lines.ts:102-104, 140-142).
- Inventory rule: blind counting exists so "the honest counter" is not "anchored by a screen value" (.claude/skills/inventory-domain/SKILL.md, "Blind counting").

## Impact
Duplicate-count reconciliation (sum vs. override) compares counts that were not independent, so a wrong first count is
copied rather than caught. Staff get unexplained "Forbidden" errors.

## Fix
For staff, have `GET /admin/stocktakes/:id` return only the caller's own lines (owner keeps all); or add a `mine=1` filter
used by the count page. Hide Fix/Recount on lines whose `counter_id` is not the current user.

## Acceptance
- A staff counter sees only lines they entered on the count page.
- No Fix/Recount button is shown that the server would reject.
- The owner's variance page still shows all counters' lines.

## Resolution
- Scoped `GET /admin/stocktakes/:id` in `artifacts/api-server/src/routes/admin/stocktakes.ts` to `counter_id = user.id` whenever `userRole === "staff"` or `?mine=1` is passed (while keeping owner access to all lines on the variance endpoint).
- Updated `StocktakeCountPage.tsx` (`?mine=1` + client staff filter) and `StocktakeRecentLines.tsx` to hide Fix Typo / Recount controls for lines not owned by the current user when not admin.
- Verified with unit tests in `artifacts/store/src/__tests__/stk-wave2c-medium.test.ts`.
