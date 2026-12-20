-- #495 (spec §7.1, FR-03, BR-14): what a service or the post took.
--   orders.carrier_name: the service (Bolt, Wolt, a taxi) or post office of the latest hand-over, 1 to 60 characters.
--   orders.tracking_ref: its tracking reference, up to 100 characters (required for post on shipped, DL025).
-- order_carrier_handoffs: one row per hand-over, written once (ST148): the service, tracking and what the shop paid
--   it. The cost is the shop's, so only the owner and the server read it (not the customer, who reads their orders).
--   A redelivery after a failed attempt (#496) adds a row; earlier trips and their costs stay.
-- No backfill: no order was handed to a service before this. Empty database and existing rows: empty or null.
ALTER TABLE public.orders
  ADD COLUMN carrier_name text,
  ADD COLUMN tracking_ref text;

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_carrier_name CHECK (carrier_name IS NULL OR char_length(btrim(carrier_name)) BETWEEN 1 AND 60),
  ADD CONSTRAINT chk_orders_tracking_ref CHECK (tracking_ref IS NULL OR char_length(btrim(tracking_ref)) BETWEEN 1 AND 100);

CREATE TABLE public.order_carrier_handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  carrier_name text NOT NULL,
  tracking_ref text,
  cost_azn numeric(12,2),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_carrier_handoffs_carrier_name_check CHECK (char_length(btrim(carrier_name)) BETWEEN 1 AND 60),
  CONSTRAINT order_carrier_handoffs_tracking_ref_check
    CHECK (tracking_ref IS NULL OR char_length(btrim(tracking_ref)) BETWEEN 1 AND 100),
  CONSTRAINT order_carrier_handoffs_cost_azn_check CHECK (cost_azn IS NULL OR cost_azn >= 0),
  CONSTRAINT order_carrier_handoffs_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_carrier_handoffs_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_order_carrier_handoffs_order ON public.order_carrier_handoffs (store_id, order_id);
CREATE INDEX idx_order_carrier_handoffs_created ON public.order_carrier_handoffs (store_id, created_at);

CREATE FUNCTION public.trg_order_carrier_handoffs_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'order_carrier_handoffs rows are written once and never changed' USING ERRCODE = 'ST148';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_order_carrier_handoffs_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.order_carrier_handoffs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_carrier_handoffs FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.order_carrier_handoffs TO authenticated, store_api;
GRANT ALL ON TABLE public.order_carrier_handoffs TO service_role;
CREATE POLICY "OrderCarrierHandoffs: admin read" ON public.order_carrier_handoffs
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.order_carrier_handoffs
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.order_carrier_handoffs AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_order_carrier_handoffs_append_only BEFORE UPDATE OR DELETE ON public.order_carrier_handoffs
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_carrier_handoffs_append_only();
CREATE TRIGGER trg_order_carrier_handoffs_guard_store_id BEFORE UPDATE ON public.order_carrier_handoffs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_carrier_handoffs_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_carrier_handoffs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
