-- #540 F4 (docs/design-notes/rbac-v1.md §9.4 step 2, Appendix C rows 1-4, 8, 12-18, 22-23, 27, 30, 32, 35; S34, S43):
-- every direct browser read of team data follows the same permission as the matching API route. The 18 read
-- policies that name the role 'staff' (users.role = 'staff' or role IN ('admin','staff')) become permission
-- policies on public.has_my_permission. With custom roles, a role name no longer says what an employee may see: a
-- Marketer (no orders.view) reading /rest/v1/orders with their own JWT now gets 0 rows, a Seller still gets the
-- orders their screens show, and removing a key takes effect on the next statement.
--
-- Rules: every new policy is TO authenticated (has_my_permission is not executable by anon) and calls
-- (SELECT public.has_my_permission('<key>')), so Postgres evaluates it once per statement (initplan), like
-- current_store_id() in 20261208100000_rls_store_id_initplan.sql. The owner holds every key, so the owner reads
-- what the old "staff/admin" policies gave. Owner-only policies (is_admin() or role 'admin') and customer "own"
-- policies are unchanged. store_isolation (restrictive) still limits every read to the caller's store.
--
-- Deviation from the §9.4 example for categories: the example puts the permission checks into the TO public
-- "Categories: public read" policy, but anon cannot execute has_my_permission, so every storefront (anon) read of
-- categories would fail with 42501. "Categories: public read" keeps only private.category_is_visible(id) for
-- everyone, and a separate TO authenticated "Categories: team read" carries the products.view / stock.view checks.
-- The rows each role can read are the same as in the example.
--
-- stock_movements: the old policy was TO public; the new one is TO authenticated (Appendix C row 23). anon never
-- passed the old role check, so anon reads 0 rows as before.
--
-- No data changes: the same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261221120200_rbac_permission_read_policies.down.sql

-- Catalog: categories (row 1).
DROP POLICY "Categories: public read" ON public.categories;
CREATE POLICY "Categories: public read" ON public.categories FOR SELECT TO public
  USING (private.category_is_visible(id));
CREATE POLICY "Categories: team read" ON public.categories FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('products.view'))
         OR (SELECT public.has_my_permission('stock.view')));

-- Orders and their detail tables (rows 13-18).
DROP POLICY "Orders: staff read" ON public.orders;
CREATE POLICY "Orders: team read" ON public.orders FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view')));

DROP POLICY "OrderItems: staff read" ON public.order_items;
CREATE POLICY "OrderItems: team read" ON public.order_items FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view')));

DROP POLICY "OrderStatusHistory: staff and admin read" ON public.order_status_history;
CREATE POLICY "OrderStatusHistory: team read" ON public.order_status_history FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view')));

DROP POLICY "OrderCalls: staff and admin read" ON public.order_calls;
CREATE POLICY "OrderCalls: team read" ON public.order_calls FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view')));

DROP POLICY "OrderTransfers: staff and admin read" ON public.order_transfers;
CREATE POLICY "OrderTransfers: team read" ON public.order_transfers FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view')));

DROP POLICY "OrderAddressChanges: staff and admin read" ON public.order_address_changes;
CREATE POLICY "OrderAddressChanges: team read" ON public.order_address_changes FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view')));

-- Delivery methods (rows 3-4): order desk and counter both pick a delivery method.
DROP POLICY "DeliveryMethods: staff and admin read" ON public.delivery_methods;
CREATE POLICY "DeliveryMethods: team read" ON public.delivery_methods FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view'))
         OR (SELECT public.has_my_permission('counter.view')));

DROP POLICY "DeliveryMethodCities: staff and admin read" ON public.delivery_method_cities;
CREATE POLICY "DeliveryMethodCities: team read" ON public.delivery_method_cities FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view'))
         OR (SELECT public.has_my_permission('counter.view')));

-- Reservations (row 22).
DROP POLICY "Reservations: staff/admin read" ON public.reservations;
CREATE POLICY "Reservations: team read" ON public.reservations FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view'))
         OR (SELECT public.has_my_permission('counter.view')));

-- Customer returns (row 2): the approver reads all; a seller reads the returns they created.
DROP POLICY "CustomerReturns: admin and own staff read" ON public.customer_returns;
CREATE POLICY "CustomerReturns: team read" ON public.customer_returns FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('refunds.approve'))
         OR (created_by = (SELECT auth.uid())
             AND ((SELECT public.has_my_permission('orders.view'))
                  OR (SELECT public.has_my_permission('counter.view')))));

-- Stock (rows 8, 12, 23, 27, 30, 32, 35).
DROP POLICY "GoodsReceipts: staff/admin read" ON public.goods_receipts;
CREATE POLICY "GoodsReceipts: team read" ON public.goods_receipts FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('stock.view')));

DROP POLICY "ReceiptLines: staff/admin read" ON public.goods_receipt_lines;
CREATE POLICY "ReceiptLines: team read" ON public.goods_receipt_lines FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('stock.view')));

DROP POLICY "Movements: staff/admin read" ON public.stock_movements;
CREATE POLICY "Movements: team read" ON public.stock_movements FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('stock.view')));

DROP POLICY "Stocktakes: staff/admin read" ON public.stocktakes;
CREATE POLICY "Stocktakes: team read" ON public.stocktakes FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('stock.view')));

DROP POLICY "StocktakeLines: staff/admin read" ON public.stocktake_lines;
CREATE POLICY "StocktakeLines: team read" ON public.stocktake_lines FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('stock.view')));

DROP POLICY "Suppliers: staff/admin read" ON public.suppliers;
CREATE POLICY "Suppliers: team read" ON public.suppliers FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('stock.view')));

DROP POLICY "variant_barcodes: staff/admin read" ON public.variant_barcodes;
CREATE POLICY "variant_barcodes: team read" ON public.variant_barcodes FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('stock.view'))
         OR (SELECT public.has_my_permission('products.view')));
