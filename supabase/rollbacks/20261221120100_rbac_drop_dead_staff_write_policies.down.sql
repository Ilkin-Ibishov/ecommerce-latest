-- Rollback of 20261221120100_rbac_drop_dead_staff_write_policies.sql (#540). Not applied by any tool.
-- Re-creates the 12 staff write policies from the catalog as they stood after 20261221100700 (originally
-- 20261130061537_remote_schema.sql and 20261130070000_restore_goods_receipt_insert_policy.sql). They stay inert
-- while the TR-1/TR-2 grants are revoked.
CREATE POLICY "ReceiptLines: staff draft delete" ON public.goods_receipt_lines AS PERMISSIVE FOR DELETE TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (EXISTS ( SELECT 1
   FROM public.goods_receipts gr
  WHERE ((gr.id = goods_receipt_lines.receipt_id) AND (gr.status = 'draft'::text))))));
CREATE POLICY "ReceiptLines: staff draft insert" ON public.goods_receipt_lines AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (EXISTS ( SELECT 1
   FROM public.goods_receipts gr
  WHERE ((gr.id = goods_receipt_lines.receipt_id) AND (gr.status = 'draft'::text))))));
CREATE POLICY "ReceiptLines: staff draft update" ON public.goods_receipt_lines AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (EXISTS ( SELECT 1
   FROM public.goods_receipts gr
  WHERE ((gr.id = goods_receipt_lines.receipt_id) AND (gr.status = 'draft'::text))))))
  WITH CHECK (((quantity > (0)::numeric) AND (EXISTS ( SELECT 1
   FROM public.goods_receipts gr
  WHERE ((gr.id = goods_receipt_lines.receipt_id) AND (gr.status = 'draft'::text))))));
CREATE POLICY "GoodsReceipts: staff draft delete" ON public.goods_receipts AS PERMISSIVE FOR DELETE TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text)));
CREATE POLICY "GoodsReceipts: staff draft insert" ON public.goods_receipts AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text) AND (posted_by IS NULL) AND (posted_at IS NULL) AND (transaction_id IS NULL)));
CREATE POLICY "GoodsReceipts: staff draft update" ON public.goods_receipts AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text)))
  WITH CHECK (((status = 'draft'::text) AND (posted_by IS NULL) AND (posted_at IS NULL) AND (transaction_id IS NULL)));
CREATE POLICY "Reservations: staff insert" ON public.reservations AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))) AND (status = 'active'::text) AND (created_by = auth.uid()) AND (fulfilled_by IS NULL) AND (released_by IS NULL)));
CREATE POLICY "StocktakeLines: staff draft delete own" ON public.stocktake_lines AS PERMISSIVE FOR DELETE TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (counter_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM public.stocktakes st
  WHERE ((st.id = stocktake_lines.stocktake_id) AND (st.status = 'draft'::text))))));
CREATE POLICY "StocktakeLines: staff draft insert" ON public.stocktake_lines AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (counter_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM public.stocktakes st
  WHERE ((st.id = stocktake_lines.stocktake_id) AND (st.status = 'draft'::text))))));
CREATE POLICY "StocktakeLines: staff draft update own" ON public.stocktake_lines AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (counter_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM public.stocktakes st
  WHERE ((st.id = stocktake_lines.stocktake_id) AND (st.status = 'draft'::text))))))
  WITH CHECK (((counter_id = auth.uid()) AND (counted_quantity >= (0)::numeric) AND (EXISTS ( SELECT 1
   FROM public.stocktakes st
  WHERE ((st.id = stocktake_lines.stocktake_id) AND (st.status = 'draft'::text))))));
CREATE POLICY "Stocktakes: staff draft insert" ON public.stocktakes AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text) AND (is_opening_count = false) AND (posted_by IS NULL) AND (posted_at IS NULL) AND (transaction_id IS NULL)));
CREATE POLICY "Stocktakes: staff draft update" ON public.stocktakes AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))) AND (status = 'draft'::text)))
  WITH CHECK (((status = 'draft'::text) AND (is_opening_count = false) AND (posted_by IS NULL) AND (posted_at IS NULL) AND (transaction_id IS NULL) AND (NOT (posting_date IS DISTINCT FROM ( SELECT s.posting_date
   FROM public.stocktakes s
  WHERE (s.id = stocktakes.id))))));
