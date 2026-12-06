# STK-004: Receipt-line and stocktake-line edit/delete routes check the parent's status but update the line by id alone, so posted documents can be altered

Status: fixed
Severity: high
Type: security
Area: Goods receipts and stocktakes (API line routes)
Files: artifacts/api-server/src/routes/admin/receipt-lines.ts:75, artifacts/api-server/src/routes/admin/receipt-lines.ts:86, artifacts/api-server/src/routes/admin/receipt-lines.ts:92, artifacts/api-server/src/routes/admin/receipt-lines.ts:105, artifacts/api-server/src/routes/admin/receipt-lines.ts:108, artifacts/api-server/src/routes/admin/stocktake-lines.ts:93, artifacts/api-server/src/routes/admin/stocktake-lines.ts:99, artifacts/api-server/src/routes/admin/stocktake-lines.ts:115, artifacts/api-server/src/routes/admin/stocktake-lines.ts:144, artifacts/api-server/src/routes/admin/receipts.ts:173, supabase/migrations/20261130070200_restore_variant_cost_basis_guards.sql:87

## Problem
`PATCH/DELETE /admin/receipts/:id/lines/:lineId` verify that receipt `:id` is a draft, then update or delete
`goods_receipt_lines` by `lineId` only. Passing any draft receipt's id with a line id from a **posted** receipt edits that
posted line's quantity and cost, or deletes it (its cost row cascades). The stocktake line routes have the same shape. No
database trigger protects lines of posted documents.

## Evidence
- Status check on the URL's receipt: `.from("goods_receipts").select("status").eq("id", receiptId)` (receipt-lines.ts:75, 105).
- Write by line id only: `.from("goods_receipt_lines").update(lineUpdates).eq("id", lineId)` (receipt-lines.ts:86); `.from("goods_receipt_line_costs").upsert({ line_id: lineId, unit_cost })` (line 92); `.from("goods_receipt_lines").delete().eq("id", lineId)` (line 108).
- `goods_receipt_line_costs.line_id ... ON DELETE CASCADE` (remote_schema.sql:3395).
- Cost replay reads the live line cost of posted receipts: `LEFT JOIN public.goods_receipt_line_costs grlc ON grlc.line_id = grl.id` and `v_unit_cost := COALESCE(v_m.receipt_cost, 0)` (20261130070200_restore_variant_cost_basis_guards.sql:87-100). The next `recompute_variant_cost` for that variant (any later receipt, sale post or stocktake) rewrites history with the altered or zero cost.
- Stocktakes: status checked on `stocktakeId` (stocktake-lines.ts:93), line read/updated/deleted by `lineId` only (lines 99, 115, 144); the variance report of a posted stocktake reads these lines live (stocktake-variance.ts:20-23).
- Only triggers on these tables: `trg_guard_stocktake_lines_track_stock` (BEFORE INSERT) and `trg_stocktake_lines_capture_snapshot` (AFTER INSERT) (remote_schema.sql:3893-3901); none on `goods_receipt_lines`.

## Impact
Any staff account can change the quantity shown on a posted receipt (receipt no longer matches the ledger) and, as owner,
change or zero the unit cost of a posted line, which silently rewrites weighted-average cost, COGS and margin history.
Posted stocktake counts can be edited after the fact. The ledger's audit value is lost.

## Fix
In each line route add `.eq("receipt_id", receiptId)` / `.eq("stocktake_id", stocktakeId)` to the read and write, and
return 404 when no row matched (also for the cost upsert: first confirm the line belongs to the draft receipt). Add a
`BEFORE UPDATE OR DELETE` trigger on `goods_receipt_lines`, `goods_receipt_line_costs` and `stocktake_lines` that refuses
changes when the parent is not `draft`, in a new migration (one concern per file).

## Acceptance
- `PATCH /admin/receipts/<draftId>/lines/<lineOfPostedReceipt>` returns 404 and changes nothing; same for DELETE and for stocktake lines.
- A direct SQL update of a posted receipt's line or line cost raises an error.
- Integration test `receipt-lines.scope.integration.test.ts` covers both cases.


## Resolution
- **What changed (API routes):** Scoped all `PATCH` and `DELETE` line reads, updates, and deletes in `receipt-lines.ts` and `stocktake-lines.ts` with `.eq("receipt_id", receiptId)` / `.eq("stocktake_id", stocktakeId)`, returning 404 when no matching row exists, and verified line membership in the draft receipt before upserting `goods_receipt_line_costs`.
- **What changed (DB layer):** Added `supabase/migrations/20261206120000_guard_posted_document_lines.sql` installing `BEFORE INSERT OR UPDATE OR DELETE` trigger `trg_guard_document_line_draft()` (`ERRCODE = '55000'`) on `public.goods_receipt_lines`, `public.goods_receipt_line_costs`, and `public.stocktake_lines` (rejecting mutations when parent status is not `'draft'`, including cross-document re-parenting, while keeping `ON DELETE CASCADE` working for draft discards and keeping `post_goods_receipt`, `reverse_goods_receipt`, and `post_stocktake` functional), plus `BEFORE DELETE` trigger `trg_guard_non_draft_document_delete()` on `public.goods_receipts` and `public.stocktakes`.
- **Commits:** `e5f2edb`, `a71580d`, `0d6ae55` (API routes); `0523ad9` (DB triggers & pgTAP)
- **Tests:** `artifacts/store/src/__tests__/stk-api-routes-guards.test.ts` (`STK-004/API-003: receipt-lines PATCH/DELETE reject line belonging to another (posted) receipt with 404`, `STK-004/API-003: stocktake-lines PATCH/DELETE reject line belonging to another stocktake with 404`); `supabase/tests/posted_document_line_guards.test.sql` (31 pgTAP assertions verified via `pnpm db:rebuild --skip-api`)
