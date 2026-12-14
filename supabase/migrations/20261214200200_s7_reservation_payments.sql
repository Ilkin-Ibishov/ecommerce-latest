-- S7 till close (design note §2, rules §6 "Reservation deposits are paid by a recorded method"): each deposit payment
-- on a till hold with its method (cash, card terminal or kartdan karta), so cash deposits enter expected cash and
-- card ones stay out of it. Written only by create_reservation and record_reservation_payment, next to the
-- reservation's paid_amount. Append-only (ST134). Starts empty: deposits recorded before S7 have no row and never
-- count in a cash box (a box only counts money after its start).
CREATE TABLE public.reservation_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  reservation_id uuid NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('cash', 'card', 'card_to_card')),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reservation_payments_reservation_id_fkey FOREIGN KEY (store_id, reservation_id)
    REFERENCES public.reservations(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT reservation_payments_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_reservation_payments_reservation ON public.reservation_payments (reservation_id);
CREATE INDEX idx_reservation_payments_store_created ON public.reservation_payments (store_id, created_at);
CREATE INDEX idx_reservation_payments_actor ON public.reservation_payments (store_id, actor_id);

CREATE FUNCTION public.trg_reservation_payments_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'reservation_payments rows are written once and never changed' USING ERRCODE = 'ST134';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_reservation_payments_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.reservation_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reservation_payments FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.reservation_payments TO authenticated, store_api;
GRANT ALL ON TABLE public.reservation_payments TO service_role;
CREATE POLICY "ReservationPayments: admin read" ON public.reservation_payments
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.reservation_payments
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.reservation_payments AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_reservation_payments_append_only BEFORE UPDATE OR DELETE ON public.reservation_payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_reservation_payments_append_only();
CREATE TRIGGER trg_reservation_payments_guard_store_id BEFORE UPDATE ON public.reservation_payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
-- The guard refuses a row outside the request's store, as on the tables around it.
CREATE TRIGGER trg_reservation_payments_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.reservation_payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
