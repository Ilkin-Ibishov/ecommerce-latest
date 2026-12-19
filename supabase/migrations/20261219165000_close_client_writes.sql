-- TR-1 / TR-2 (security requirements, 2026-12-19): browsers may no longer write to these 13 tables through Supabase
-- REST. Only the API writes them (service_role with x-store-id, or store_api). Before this, anon and authenticated
-- held INSERT, UPDATE and DELETE, and an "admin all" policy let any users.role = 'admin' session write directly:
-- page HTML that skipped sanitize-html (stored XSS on the storefront), order totals and statuses, coupon limits,
-- banner image links, comment moderation, reservations, goods receipts and stocktakes, all without the API's
-- checks or audit rows.
--
-- The admin panel and storefront only read these tables directly (artifacts/store/src/lib/queries), so reads stay:
-- each "admin all" policy becomes "admin read" FOR SELECT with the same USING expression and roles. Public read,
-- staff read, store_api_scope and store_isolation policies are unchanged. The staff draft write policies on
-- goods_receipts, goods_receipt_lines, stocktakes, stocktake_lines and reservations stay in place but no longer
-- apply, because the grants they need are gone; the API's own routes create and edit drafts.
--
-- No data changes: the same on an empty database and on one with rows.
-- Rollback: GRANT INSERT, UPDATE, DELETE back to the roles below and recreate the "admin all" policies FOR ALL.

-- 1. Grants. order_admin_notes never granted anon anything; comments never granted INSERT. REVOKE of a privilege
--    that is not held is a no-op, so one statement covers all 13.
REVOKE INSERT, UPDATE, DELETE ON
  public.pages,
  public.page_translations,
  public.orders,
  public.order_items,
  public.order_admin_notes,
  public.coupons,
  public.banners,
  public.comments,
  public.reservations,
  public.goods_receipts,
  public.goods_receipt_lines,
  public.stocktakes,
  public.stocktake_lines
FROM anon, authenticated;

-- 2. "admin all" (FOR ALL) becomes "admin read" (FOR SELECT), same USING and roles.
DROP POLICY "Pages: admin all" ON public.pages;
CREATE POLICY "Pages: admin read" ON public.pages FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));

DROP POLICY "PageTranslations: admin all" ON public.page_translations;
CREATE POLICY "PageTranslations: admin read" ON public.page_translations FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));

DROP POLICY "Orders: admin all" ON public.orders;
CREATE POLICY "Orders: admin read" ON public.orders FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));

DROP POLICY "OrderItems: admin all" ON public.order_items;
CREATE POLICY "OrderItems: admin read" ON public.order_items FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));

DROP POLICY "OrderAdminNotes: admin all" ON public.order_admin_notes;
CREATE POLICY "OrderAdminNotes: admin read" ON public.order_admin_notes FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY "Coupons: admin all" ON public.coupons;
CREATE POLICY "Coupons: admin read" ON public.coupons FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));

DROP POLICY "Banners: admin all" ON public.banners;
CREATE POLICY "Banners: admin read" ON public.banners FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));

DROP POLICY "Comments: admin all" ON public.comments;
CREATE POLICY "Comments: admin read" ON public.comments FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));

DROP POLICY "Reservations: admin all" ON public.reservations;
CREATE POLICY "Reservations: admin read" ON public.reservations FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));

DROP POLICY "GoodsReceipts: admin all" ON public.goods_receipts;
CREATE POLICY "GoodsReceipts: admin read" ON public.goods_receipts FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY "ReceiptLines: admin all" ON public.goods_receipt_lines;
CREATE POLICY "ReceiptLines: admin read" ON public.goods_receipt_lines FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY "Stocktakes: admin all" ON public.stocktakes;
CREATE POLICY "Stocktakes: admin read" ON public.stocktakes FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY "StocktakeLines: admin all" ON public.stocktake_lines;
CREATE POLICY "StocktakeLines: admin read" ON public.stocktake_lines FOR SELECT TO authenticated
  USING (public.is_admin());
