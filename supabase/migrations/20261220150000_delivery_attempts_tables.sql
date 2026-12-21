-- #496 (spec §4.3, FR-05, FR-06, BR-15, Q-11, E-12, E-13): failed delivery attempts and the cancel after one.
-- orders.next_delivery_date: the day the customer agreed for the next try (set with an attempt or a redelivery).
-- order_delivery_attempts: one row per failed attempt, written once (ST149): its number, reason, note, the next day
--   agreed and who recorded it. The attempt count decides when only the owner may send the order again (BR-15).
-- order_failed_cancels: the cancel of an order after a failed attempt, written once (ST153): who caused it, what the
--   customer paid by transfer, the delivery fee the shop keeps when the customer caused it and what is to be refunded
--   by transfer (Q-11). Money still leaves the bank as today: the owner records the transfer out on the money page.
-- Both are read by the owner and the server only. Empty on an empty database and on one with rows (nothing to backfill).
ALTER TABLE public.orders ADD COLUMN next_delivery_date date;

CREATE TABLE public.order_delivery_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  attempt_no integer NOT NULL,
  reason text NOT NULL,
  note text,
  next_delivery_date date,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_delivery_attempts_attempt_no_check CHECK (attempt_no >= 1),
  CONSTRAINT order_delivery_attempts_reason_check
    CHECK (reason IN ('not_home', 'no_answer', 'wrong_address', 'customer_rescheduled', 'other')),
  CONSTRAINT order_delivery_attempts_note_check
    CHECK (note IS NULL OR char_length(btrim(note)) BETWEEN 1 AND 500),
  CONSTRAINT order_delivery_attempts_other_note CHECK (reason <> 'other' OR note IS NOT NULL),
  CONSTRAINT order_delivery_attempts_order_no_key UNIQUE (store_id, order_id, attempt_no),
  CONSTRAINT order_delivery_attempts_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_delivery_attempts_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_order_delivery_attempts_created ON public.order_delivery_attempts (store_id, created_at);

CREATE TABLE public.order_failed_cancels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  fault text NOT NULL,
  paid_by_transfer numeric(12,2) NOT NULL,
  kept_fee numeric(12,2) NOT NULL,
  refund_due numeric(12,2) NOT NULL,
  reason text,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_failed_cancels_fault_check CHECK (fault IN ('customer', 'shop')),
  CONSTRAINT order_failed_cancels_paid_check CHECK (paid_by_transfer >= 0),
  CONSTRAINT order_failed_cancels_kept_fee_check CHECK (kept_fee >= 0),
  CONSTRAINT order_failed_cancels_refund_due_check CHECK (refund_due >= 0),
  CONSTRAINT order_failed_cancels_sum_check CHECK (kept_fee + refund_due = paid_by_transfer),
  CONSTRAINT order_failed_cancels_reason_check CHECK (reason IS NULL OR char_length(btrim(reason)) BETWEEN 1 AND 500),
  CONSTRAINT order_failed_cancels_order_id_key UNIQUE (store_id, order_id),
  CONSTRAINT order_failed_cancels_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_failed_cancels_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE FUNCTION public.trg_order_delivery_attempts_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'order_delivery_attempts rows are written once and never changed' USING ERRCODE = 'ST149';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_order_delivery_attempts_append_only() FROM PUBLIC, anon, authenticated, store_api;

CREATE FUNCTION public.trg_order_failed_cancels_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'order_failed_cancels rows are written once and never changed' USING ERRCODE = 'ST153';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_order_failed_cancels_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.order_delivery_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_delivery_attempts FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.order_delivery_attempts TO authenticated, store_api;
GRANT ALL ON TABLE public.order_delivery_attempts TO service_role;
CREATE POLICY "OrderDeliveryAttempts: admin read" ON public.order_delivery_attempts
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.order_delivery_attempts
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.order_delivery_attempts AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_order_delivery_attempts_append_only BEFORE UPDATE OR DELETE ON public.order_delivery_attempts
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_delivery_attempts_append_only();
CREATE TRIGGER trg_order_delivery_attempts_guard_store_id BEFORE UPDATE ON public.order_delivery_attempts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_delivery_attempts_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_delivery_attempts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.order_failed_cancels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_failed_cancels FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.order_failed_cancels TO authenticated, store_api;
GRANT ALL ON TABLE public.order_failed_cancels TO service_role;
CREATE POLICY "OrderFailedCancels: admin read" ON public.order_failed_cancels
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.order_failed_cancels
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.order_failed_cancels AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_order_failed_cancels_append_only BEFORE UPDATE OR DELETE ON public.order_failed_cancels
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_failed_cancels_append_only();
CREATE TRIGGER trg_order_failed_cancels_guard_store_id BEFORE UPDATE ON public.order_failed_cancels
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_failed_cancels_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_failed_cancels
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
