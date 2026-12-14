-- S9 (roles-and-permissions.md §2): a seller sees all orders of the store, their lines and status history, so they
-- can take phone orders, log calls, record transfers and edit before dispatch. Line costs (order_item_costs) and the
-- owner's notes (order_admin_notes) stay owner only. Couriers get nothing here (their screen is S10).
CREATE POLICY "Orders: staff read" ON public.orders
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users AS u WHERE u.id = (SELECT auth.uid()) AND u.role = 'staff'));

CREATE POLICY "OrderItems: staff read" ON public.order_items
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users AS u WHERE u.id = (SELECT auth.uid()) AND u.role = 'staff'));

CREATE POLICY "OrderStatusHistory: staff and admin read" ON public.order_status_history
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users AS u
                 WHERE u.id = (SELECT auth.uid()) AND u.role IN ('admin', 'staff')));
