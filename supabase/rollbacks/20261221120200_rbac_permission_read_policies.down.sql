-- Rollback of 20261221120200_rbac_permission_read_policies.sql (#540). Not applied by any tool.
-- Drops the 19 permission policies and re-creates the 18 role-named read policies from the catalog as they stood
-- after 20261221100700 (originally 20261130061537_remote_schema.sql, 20261214180100_orders_seller_read.sql,
-- 20261214180200_order_calls.sql, 20261214180300_order_transfers.sql, 20261215140100_delivery_methods.sql,
-- 20261216110000_s11_customer_returns.sql, 20261218140100_category_visible_own_store.sql and
-- 20261220100000_order_address_changes.sql).
DROP POLICY "Categories: public read" ON public.categories;
DROP POLICY "Categories: team read" ON public.categories;
DROP POLICY "Orders: team read" ON public.orders;
DROP POLICY "OrderItems: team read" ON public.order_items;
DROP POLICY "OrderStatusHistory: team read" ON public.order_status_history;
DROP POLICY "OrderCalls: team read" ON public.order_calls;
DROP POLICY "OrderTransfers: team read" ON public.order_transfers;
DROP POLICY "OrderAddressChanges: team read" ON public.order_address_changes;
DROP POLICY "DeliveryMethods: team read" ON public.delivery_methods;
DROP POLICY "DeliveryMethodCities: team read" ON public.delivery_method_cities;
DROP POLICY "Reservations: team read" ON public.reservations;
DROP POLICY "CustomerReturns: team read" ON public.customer_returns;
DROP POLICY "GoodsReceipts: team read" ON public.goods_receipts;
DROP POLICY "ReceiptLines: team read" ON public.goods_receipt_lines;
DROP POLICY "Movements: team read" ON public.stock_movements;
DROP POLICY "Stocktakes: team read" ON public.stocktakes;
DROP POLICY "StocktakeLines: team read" ON public.stocktake_lines;
DROP POLICY "Suppliers: team read" ON public.suppliers;
DROP POLICY "variant_barcodes: team read" ON public.variant_barcodes;

CREATE POLICY "Categories: public read" ON public.categories AS PERMISSIVE FOR SELECT TO public
  USING ((private.category_is_visible(id) OR (EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text])))))));
CREATE POLICY "CustomerReturns: admin and own staff read" ON public.customer_returns AS PERMISSIVE FOR SELECT TO authenticated
  USING ((public.is_admin() OR ((created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND (u.role = 'staff'::text)))))));
CREATE POLICY "DeliveryMethodCities: staff and admin read" ON public.delivery_method_cities AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "DeliveryMethods: staff and admin read" ON public.delivery_methods AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "ReceiptLines: staff/admin read" ON public.goods_receipt_lines AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "GoodsReceipts: staff/admin read" ON public.goods_receipts AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "OrderAddressChanges: staff and admin read" ON public.order_address_changes AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "OrderCalls: staff and admin read" ON public.order_calls AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "OrderItems: staff read" ON public.order_items AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND (u.role = 'staff'::text)))));
CREATE POLICY "OrderStatusHistory: staff and admin read" ON public.order_status_history AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "OrderTransfers: staff and admin read" ON public.order_transfers AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "Orders: staff read" ON public.orders AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND (u.role = 'staff'::text)))));
CREATE POLICY "Reservations: staff/admin read" ON public.reservations AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "Movements: staff/admin read" ON public.stock_movements AS PERMISSIVE FOR SELECT TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "StocktakeLines: staff/admin read" ON public.stocktake_lines AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "Stocktakes: staff/admin read" ON public.stocktakes AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "Suppliers: staff/admin read" ON public.suppliers AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "variant_barcodes: staff/admin read" ON public.variant_barcodes AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
