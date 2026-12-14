-- S7 till close (design note §2, rules §6): non-sale cash in and out of the box that a person records by hand: a
-- top-up, an owner take-out or a deposit handed back. Each has an amount, a reason and the person who gave or took
-- the money. A mistake is undone by the owner with a reversal row (once per movement, never of a reversal).
-- client_key makes a resent request record once. Append-only (ST134); written only by record_cash_movement and
-- reverse_cash_movement. Expenses (S8) and cash refunds (S11) come from their own tables. Starts empty: the same on
-- an empty database and on one with rows.
CREATE TABLE public.cash_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  kind text NOT NULL CHECK (kind IN ('top_up', 'owner_take_out', 'deposit_refund', 'reversal')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (char_length(trim(reason)) > 0 AND char_length(reason) <= 500),
  person_id uuid,
  reservation_id uuid,
  reverses_id uuid,
  actor_id uuid NOT NULL,
  client_key uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_cash_movements_reverses CHECK ((kind = 'reversal') = (reverses_id IS NOT NULL)),
  CONSTRAINT chk_cash_movements_person CHECK (kind = 'reversal' OR person_id IS NOT NULL),
  CONSTRAINT chk_cash_movements_reservation CHECK (reservation_id IS NULL OR kind = 'deposit_refund'),
  CONSTRAINT cash_movements_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT cash_movements_reverses_id_fkey FOREIGN KEY (store_id, reverses_id)
    REFERENCES public.cash_movements(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT cash_movements_person_id_fkey FOREIGN KEY (store_id, person_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT cash_movements_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT cash_movements_reservation_id_fkey FOREIGN KEY (store_id, reservation_id)
    REFERENCES public.reservations(store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_cash_movements_reverses ON public.cash_movements (reverses_id);
CREATE UNIQUE INDEX uq_cash_movements_client_key ON public.cash_movements (store_id, client_key);
CREATE INDEX idx_cash_movements_store_created ON public.cash_movements (store_id, created_at);
CREATE INDEX idx_cash_movements_person ON public.cash_movements (store_id, person_id);
CREATE INDEX idx_cash_movements_actor ON public.cash_movements (store_id, actor_id);
CREATE INDEX idx_cash_movements_reservation ON public.cash_movements (store_id, reservation_id);

CREATE FUNCTION public.trg_cash_movements_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'cash_movements rows are written once and never changed' USING ERRCODE = 'ST134';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_cash_movements_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.cash_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cash_movements FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.cash_movements TO authenticated, store_api;
GRANT ALL ON TABLE public.cash_movements TO service_role;
CREATE POLICY "CashMovements: admin read" ON public.cash_movements
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.cash_movements
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.cash_movements AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_cash_movements_append_only BEFORE UPDATE OR DELETE ON public.cash_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_cash_movements_append_only();
CREATE TRIGGER trg_cash_movements_guard_store_id BEFORE UPDATE ON public.cash_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_cash_movements_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.cash_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
