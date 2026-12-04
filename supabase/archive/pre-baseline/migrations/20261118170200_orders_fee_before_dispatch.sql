-- Enforce delivery fee recorded before goods move (spec §5, note §4).
-- Status cannot be courier_assigned, shipped, or delivered while delivery_fee_azn is NULL.
-- NOT VALID (spec §9.3): existing rows all have a NULL fee, so validating them would abort with
-- 23514 on any database holding a dispatched order. The check applies to new writes only.

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_fee_before_dispatch
  CHECK (status NOT IN ('courier_assigned', 'shipped', 'delivered') OR delivery_fee_azn IS NOT NULL)
  NOT VALID;
