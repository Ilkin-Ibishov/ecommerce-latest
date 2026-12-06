# STK-015: Stocktake resolve / opening-cost / discard endpoints do not check the stocktake's state or their input, and stock-affecting edits are not audited

Status: fixed
Severity: medium
Type: defect
Area: Stocktakes and receipt lines (API)
Files: artifacts/api-server/src/routes/admin/stocktakes.ts:164, artifacts/api-server/src/routes/admin/stocktakes.ts:187, artifacts/api-server/src/routes/admin/stocktakes.ts:203, artifacts/api-server/src/routes/admin/stocktakes.ts:146, artifacts/api-server/src/routes/admin/stocktake-lines.ts:32, artifacts/api-server/src/routes/admin/receipt-lines.ts:31, supabase/migrations/20261130061537_remote_schema.sql:2266

## Problem
`POST /admin/stocktakes/:id/resolve` never checks that the stocktake is a draft, nor that `chosen_line_id` is a line of this
stocktake **and this variant**, and it stores the client's `resolved_quantity` rather than the chosen line's count.
`post_stocktake` takes the override snapshot from whatever line id was stored, so a mismatched line produces a delta
against another variant's snapshot. `POST /opening-costs` accepts writes on posted and non-opening stocktakes and turns
bad input into `NaN`. `DELETE /admin/stocktakes/:id` answers `{ success: true }` when nothing was deleted (non-draft).
None of these, nor stocktake create/edit, line add/edit/delete, or receipt line add/edit/delete, writes an audit entry.

## Evidence
- Resolve: no status read; payload check is only `variant_id`, `resolution_type`, `typeof resolved_quantity === "number"` (stocktakes.ts:170-172); upsert stores `chosen_line_id: chosen_line_id ?? null, resolved_quantity` as given (lines 187-197).
- Posting uses it unchecked: `LEFT JOIN LATERAL (SELECT stls.snapshot_on_hand FROM public.stocktake_line_snapshots stls WHERE stls.line_id = sr.chosen_line_id) override_snap ON sr.resolution_type = 'override'` and `WHEN sr.resolution_type = 'override' THEN sr.resolved_quantity` (remote_schema.sql:2264-2267, 2300-2306) — no join back to the variant.
- Opening costs: no status or `is_opening_count` check, `opening_unit_cost: Number(c.opening_unit_cost)` (stocktakes.ts:203-217).
- Discard: `.delete().eq("id", id).eq("status", "draft")` then `return res.json({ success: true })` regardless of rows affected (stocktakes.ts:146-148).
- Audit: in `stocktakes.ts` only `post_stocktake` calls `writeAudit` (line 232); `stocktake-lines.ts` and `receipt-lines.ts` import no audit at all, while `receipts.ts` audits create/update/delete/post/reverse.

## Impact
A stale browser tab or a crafted request can change resolutions of a posted count (the posted variance report then
disagrees with the ledger) or post a correction computed against the wrong snapshot. The owner cannot see who changed a
count, a resolution, or a received quantity/cost before posting — the inputs to every stock and cost movement.

## Fix
In `/resolve`: require `status === 'draft'`; for `override`, load the line by `chosen_line_id` with `.eq("stocktake_id", id).eq("variant_id", variant_id)`, 400 if missing, and store that line's `counted_quantity`; for `sum`, compute the sum server-side. In `/opening-costs`: require a draft opening count and validate each cost with Zod (finite, ≥ 0, uuid variant). In DELETE: `.select()` the deleted rows and 400/404 when none. Add `writeAudit` calls to the listed mutations.

## Acceptance
- Resolve/opening-costs on a posted stocktake return 400 and change nothing.
- An override naming a line of another variant returns 400.
- Deleting a posted stocktake returns an error.
- Each stocktake and receipt-line mutation produces an audit row with actor and details.

## Resolution
Fixed 2026-12-06 in Round A (`6975df3`). Draft-status checks, opening-costs validation, and delete status checks were already added in prior STK fixes; in Round A, updated `POST /admin/stocktakes/:id/resolve` (`stocktakes.ts`) to compute `resolved_quantity` server-side from the chosen `stocktake_lines.counted_quantity` (for `override`, requiring `chosen_line_id`) or the sum of `stocktake_lines.counted_quantity` (for `sum`), ignoring client-supplied `resolved_quantity`, and added `writeAudit` calls across `stocktakes.ts` (create, update, resolve, opening-costs), `stocktake-lines.ts` (add, update, delete), and `receipt-lines.ts` (add, update, delete). Covered by `artifacts/store/src/__tests__/stk-015-resolve-and-audit.test.ts` and `stk-stocktake-audit-guards.test.ts`.
