# API-003: Receipt and stocktake line routes edit lines of posted documents

Status: fixed
Severity: high
Type: security
Area: Admin API — goods receipt lines, stocktake lines
Files: artifacts/api-server/src/routes/admin/receipt-lines.ts:68, artifacts/api-server/src/routes/admin/receipt-lines.ts:86, artifacts/api-server/src/routes/admin/receipt-lines.ts:92, artifacts/api-server/src/routes/admin/receipt-lines.ts:108, artifacts/api-server/src/routes/admin/stocktake-lines.ts:99, artifacts/api-server/src/routes/admin/stocktake-lines.ts:115, artifacts/api-server/src/routes/admin/stocktake-lines.ts:144

## Problem
`PATCH` and `DELETE /admin/receipts/:id/lines/:lineId` check that receipt `:id` is a draft. They then update
or delete the line by `lineId` alone, without `.eq("receipt_id", id)`. The stocktake line routes work the same
way. Any staff member can pass the id of any draft receipt or stocktake together with the `lineId` of a
**posted** one, and change or delete a line of a posted document. No database trigger stops this.
`schema.snapshot.txt` has no trigger on `goods_receipt_lines`. `stocktake_lines` triggers fire on
INSERT only (`schema.snapshot.txt:3431-3432`).

## Evidence
- `receipt-lines.ts:74-75` checks the receipt from the URL; `:86` `.from("goods_receipt_lines").update(lineUpdates).eq("id", lineId)`;
  `:92` owner path `.from("goods_receipt_line_costs").upsert({ line_id: lineId, unit_cost })`;
  `:104-108` same check, then `.delete().eq("id", lineId)`.
- `stocktake-lines.ts:93-97` checks the stocktake from the URL; `:99` loads the line by `lineId` only; `:112-115` updates by
  `lineId`; `:137-144` deletes by `lineId`.
- Effect on money: `recompute_variant_cost` joins `goods_receipt_lines` and `goods_receipt_line_costs` to price
  receipt movements (`remote_schema.sql:2512-2516`). Deleting a posted line cascades its cost row
  (`goods_receipt_line_costs_line_id_fkey ... ON DELETE CASCADE`, `remote_schema.sql:3395`). The next
  recompute then prices that receipt without the line's cost, which changes cost basis and margin
  figures. The stock ledger stays correct (`reverse_goods_receipt` reads `stock_movements`), but the
  receipt document no longer matches it.
- Overlaps with: STK-004.

## Impact
A staff member (or a stolen staff session) can rewrite or erase posted goods-receipt and stocktake
history, which the design treats as immutable. That changes the owner's cost and margin reports with
no record: neither line route writes an audit row.

## Fix
In all four handlers add `.eq("receipt_id", receiptId)` / `.eq("stocktake_id", stocktakeId)` to the line
read, update and delete. Answer 404 when no row matches (use `.select("id")` on update/delete and check the
length). Do the same for the `goods_receipt_line_costs` upsert: first confirm that the line belongs to the
draft receipt. Defence in depth: add a BEFORE UPDATE/DELETE trigger on `goods_receipt_lines` and
`stocktake_lines` that raises when the parent is not `draft`.

## Acceptance
- `PATCH /admin/receipts/<draftId>/lines/<lineOfPostedReceipt>` returns 404 and the line is unchanged (api-integration test).
- `DELETE /admin/stocktakes/<draftId>/lines/<lineOfPostedStocktake>` returns 404 and the line still exists.
- A direct SQL `UPDATE goods_receipt_lines` on a posted receipt's line fails (pgTAP test).


## Resolution
- **What changed (API routes):** Added `.eq("receipt_id", receiptId)` / `.eq("stocktake_id", stocktakeId)` scoping on line reads, updates, and deletes in `receipt-lines.ts` and `stocktake-lines.ts`, confirmed line ownership before upserting `goods_receipt_line_costs`, and returned 404 when no row matches.
- **What changed (DB layer):** Added `supabase/migrations/20261206120000_guard_posted_document_lines.sql` installing `BEFORE INSERT OR UPDATE OR DELETE` trigger `trg_guard_document_line_draft()` (`ERRCODE = '55000'`) on `public.goods_receipt_lines`, `public.goods_receipt_line_costs`, and `public.stocktake_lines` (refusing mutations when the parent receipt/stocktake is not `'draft'`, including cross-document re-parenting, while preserving `ON DELETE CASCADE` on draft deletion and leaving `post_goods_receipt`, `reverse_goods_receipt`, and `post_stocktake` working), plus `BEFORE DELETE` trigger `trg_guard_non_draft_document_delete()` on `public.goods_receipts` and `public.stocktakes`.
- **Commits:** `e5f2edb`, `a71580d`, `0d6ae55` (API routes); `0523ad9` (DB triggers & pgTAP)
- **Tests:** `artifacts/store/src/__tests__/stk-api-routes-guards.test.ts` (`STK-004/API-003: receipt-lines PATCH/DELETE...`, `STK-004/API-003: stocktake-lines PATCH/DELETE...`); `supabase/tests/posted_document_line_guards.test.sql` (31 pgTAP assertions verified via `pnpm db:rebuild --skip-api`)
