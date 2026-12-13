-- S3 (audit #6): cost tables are written only by the database cost functions. The API role, an owner's token
-- and a seller's token keep read access where RLS already allows it, and lose every direct write.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.stock_movement_costs FROM anon, authenticated, store_api;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.variant_costs FROM anon, authenticated, store_api;

DROP POLICY "VariantCosts: admin write" ON public.variant_costs;
DROP POLICY "MovementCosts: admin only" ON public.stock_movement_costs;
CREATE POLICY "MovementCosts: admin read" ON public.stock_movement_costs
  FOR SELECT TO authenticated USING (public.is_admin());
