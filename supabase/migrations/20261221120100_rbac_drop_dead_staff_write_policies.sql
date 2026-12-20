-- #540 F4 (docs/design-notes/rbac-v1.md §9.4, Appendix C rows 5-7, 9-11, 21, 24-26, 28-29; S34): drop the 12 staff
-- write policies on goods_receipts, goods_receipt_lines, stocktakes, stocktake_lines and reservations. They name the
-- role 'staff', and they have not applied since TR-1/TR-2 (20261219165000_close_client_writes.sql) revoked INSERT,
-- UPDATE and DELETE on these tables from anon and authenticated; the API's own routes create and edit drafts and
-- reservations. Dropping them changes no access (supabase/tests/client_writes_closed.test.sql still holds) and
-- removes role names from RLS. The read policies on these tables are replaced in 20261221120200.
--
-- No data changes: the same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261221120100_rbac_drop_dead_staff_write_policies.down.sql
DROP POLICY "ReceiptLines: staff draft delete" ON public.goods_receipt_lines;
DROP POLICY "ReceiptLines: staff draft insert" ON public.goods_receipt_lines;
DROP POLICY "ReceiptLines: staff draft update" ON public.goods_receipt_lines;
DROP POLICY "GoodsReceipts: staff draft delete" ON public.goods_receipts;
DROP POLICY "GoodsReceipts: staff draft insert" ON public.goods_receipts;
DROP POLICY "GoodsReceipts: staff draft update" ON public.goods_receipts;
DROP POLICY "Reservations: staff insert" ON public.reservations;
DROP POLICY "StocktakeLines: staff draft delete own" ON public.stocktake_lines;
DROP POLICY "StocktakeLines: staff draft insert" ON public.stocktake_lines;
DROP POLICY "StocktakeLines: staff draft update own" ON public.stocktake_lines;
DROP POLICY "Stocktakes: staff draft insert" ON public.stocktakes;
DROP POLICY "Stocktakes: staff draft update" ON public.stocktakes;
