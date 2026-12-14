-- S7 follow-up (#346; rules 06-money): how the customer paid for a pickup order at the shop. One row per order, written
-- by set_pickup_order_delivered when the seller hands the order over: the amount still to collect (order_marks) and
-- cash or card. Cash counts into the cash box's expected cash (cash_box_totals 'pickup_cash'). Written once and never
-- changed (ST144). Starts empty: the same on an empty database and on one with rows.
CREATE TABLE public.pickup_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  method text NOT NULL CHECK (method IN ('cash', 'card')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pickup_payments_order_id_key UNIQUE (store_id, order_id),
  CONSTRAINT pickup_payments_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT pickup_payments_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_pickup_payments_actor ON public.pickup_payments (store_id, actor_id);

CREATE FUNCTION public.trg_pickup_payments_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'pickup_payments rows are written once and never changed' USING ERRCODE = 'ST144';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_pickup_payments_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.pickup_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pickup_payments FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.pickup_payments TO authenticated, store_api;
GRANT ALL ON TABLE public.pickup_payments TO service_role;
CREATE POLICY "PickupPayments: admin read" ON public.pickup_payments
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.pickup_payments
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.pickup_payments AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_pickup_payments_append_only BEFORE UPDATE OR DELETE ON public.pickup_payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_pickup_payments_append_only();
CREATE TRIGGER trg_pickup_payments_guard_store_id BEFORE UPDATE ON public.pickup_payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_pickup_payments_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.pickup_payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
