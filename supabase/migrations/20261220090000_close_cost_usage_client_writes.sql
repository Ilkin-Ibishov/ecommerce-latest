-- FR-2.4, first batch (follow-up to 20261219165000_close_client_writes.sql, money review note C on PR #521):
-- browsers may no longer write these 6 tables through Supabase REST. Only the API writes them (service_role with
-- x-store-id, or store_api). Before this, anon and authenticated held INSERT, UPDATE and DELETE, and an admin
-- policy FOR ALL let any admin session write directly. Example: raising stocktake_line_snapshots.snapshot_on_hand
-- from 10 to 50 before posting made the stocktake adjustment off by 40 units; editing receipt or opening costs
-- changed the cost basis; deleting coupon_usages rows reset a coupon's per-user limit.
--
-- Nothing in the browser writes or reads these tables (artifacts/store/src has no reference to them). The API
-- writes them with req.admin (service_role); the database writes them only in SECURITY DEFINER functions
-- (place_order, set_order_status, trg_capture_stocktake_line_snapshot, trg_resnapshot_stocktake_line,
-- purge_store_data).
-- Reads stay as #521 kept them: each admin FOR ALL policy becomes "admin read" FOR SELECT with the same USING
-- expression and roles. "CouponUsages: own" (SELECT), store_api_scope and store_isolation are unchanged.
--
-- No data changes: the same on an empty database and on one with rows.
-- Rollback: GRANT INSERT, UPDATE, DELETE back to anon and authenticated on the 6 tables and recreate the policies
-- below FOR ALL under their old names ("CouponUsages: admin", "<name>: admin only", with CHECK public.is_admin()).

-- 1. Grants.
REVOKE INSERT, UPDATE, DELETE ON
  public.stocktake_line_snapshots,
  public.stocktake_resolutions,
  public.stocktake_opening_costs,
  public.goods_receipt_costs,
  public.goods_receipt_line_costs,
  public.coupon_usages
FROM anon, authenticated;

-- 2. Admin FOR ALL becomes "admin read" FOR SELECT, same USING and roles.
DROP POLICY "LineSnapshots: admin only" ON public.stocktake_line_snapshots;
CREATE POLICY "LineSnapshots: admin read" ON public.stocktake_line_snapshots FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY "StocktakeResolutions: admin only" ON public.stocktake_resolutions;
CREATE POLICY "StocktakeResolutions: admin read" ON public.stocktake_resolutions FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY "StocktakeOpeningCosts: admin only" ON public.stocktake_opening_costs;
CREATE POLICY "StocktakeOpeningCosts: admin read" ON public.stocktake_opening_costs FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY "ReceiptCosts: admin only" ON public.goods_receipt_costs;
CREATE POLICY "ReceiptCosts: admin read" ON public.goods_receipt_costs FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY "ReceiptLineCosts: admin only" ON public.goods_receipt_line_costs;
CREATE POLICY "ReceiptLineCosts: admin read" ON public.goods_receipt_line_costs FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY "CouponUsages: admin" ON public.coupon_usages;
CREATE POLICY "CouponUsages: admin read" ON public.coupon_usages FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));
