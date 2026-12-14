-- S7 courier hand-over (design note §2, rules §6 courier settlement): a courier hands over the cash of delivered
-- orders. courier_handovers holds one hand-over (who, the cash handed, what was expected, the shortfall left as the
-- courier's debt, the part that paid old debt, extra cash flagged for the owner); courier_handover_orders the orders
-- it settles, each cash or card (the courier's terminal). A seller's hand-over waits for the owner, who confirms it or
-- reopens it with a reason; a reopened hand-over is never changed again and its orders return to the list (`active`
-- turns false). courier_debt_writeoffs: the owner writes a courier's debt off with a reason. Written only by the S7
-- SECURITY DEFINER functions; updates follow the status path in a trigger (ST142). All start empty: the same on an
-- empty database and on one with rows.
CREATE TABLE public.courier_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  courier_id uuid NOT NULL,
  cash_amount numeric(12,2) NOT NULL CHECK (cash_amount >= 0),
  expected_cash numeric(12,2) NOT NULL CHECK (expected_cash >= 0),
  card_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (card_amount >= 0),
  shortfall numeric(12,2) NOT NULL CHECK (shortfall >= 0),
  debt_paid numeric(12,2) NOT NULL CHECK (debt_paid >= 0),
  extra_amount numeric(12,2) NOT NULL CHECK (extra_amount >= 0),
  status text NOT NULL CHECK (status IN ('waiting_owner', 'confirmed', 'reopened')),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  accepted_by uuid NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by uuid,
  confirmed_at timestamptz,
  reopened_by uuid,
  reopened_at timestamptz,
  reopen_reason text,
  client_key uuid,
  CONSTRAINT chk_courier_handovers_math CHECK (
    cash_amount + shortfall = expected_cash + debt_paid + extra_amount AND (shortfall = 0 OR debt_paid + extra_amount = 0)),
  CONSTRAINT chk_courier_handovers_confirmed CHECK ((confirmed_at IS NULL) = (confirmed_by IS NULL)
    AND (status <> 'confirmed' OR confirmed_at IS NOT NULL)),
  CONSTRAINT chk_courier_handovers_reopened CHECK ((status = 'reopened') = (reopened_at IS NOT NULL)
    AND (reopened_at IS NULL) = (reopened_by IS NULL)
    AND (reopened_at IS NULL OR (char_length(trim(reopen_reason)) > 0 AND char_length(reopen_reason) <= 500))
    AND (reopened_at IS NOT NULL OR reopen_reason IS NULL)),
  CONSTRAINT courier_handovers_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT courier_handovers_courier_id_fkey FOREIGN KEY (store_id, courier_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT courier_handovers_accepted_by_fkey FOREIGN KEY (store_id, accepted_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT courier_handovers_confirmed_by_fkey FOREIGN KEY (store_id, confirmed_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT courier_handovers_reopened_by_fkey FOREIGN KEY (store_id, reopened_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX uq_courier_handovers_client_key ON public.courier_handovers (store_id, client_key);
CREATE INDEX idx_courier_handovers_store_accepted ON public.courier_handovers (store_id, accepted_at);
CREATE INDEX idx_courier_handovers_courier ON public.courier_handovers (store_id, courier_id);
CREATE INDEX idx_courier_handovers_accepted_by ON public.courier_handovers (store_id, accepted_by);
CREATE INDEX idx_courier_handovers_confirmed_by ON public.courier_handovers (store_id, confirmed_by);
CREATE INDEX idx_courier_handovers_reopened_by ON public.courier_handovers (store_id, reopened_by);
CREATE INDEX idx_courier_handovers_waiting ON public.courier_handovers (store_id) WHERE status = 'waiting_owner';

CREATE TABLE public.courier_handover_orders (
  handover_id uuid NOT NULL,
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  method text NOT NULL CHECK (method IN ('cash', 'card')),
  cash_expected numeric(12,2) NOT NULL CHECK (cash_expected >= 0),
  card_amount numeric(12,2) NOT NULL CHECK (card_amount >= 0),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (handover_id, order_id),
  CONSTRAINT chk_courier_handover_orders_method CHECK (
    (method = 'cash' AND card_amount = 0) OR (method = 'card' AND cash_expected = 0)),
  CONSTRAINT courier_handover_orders_handover_id_fkey FOREIGN KEY (store_id, handover_id)
    REFERENCES public.courier_handovers(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT courier_handover_orders_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT
);
-- An order is in one active hand-over at most (ST141).
CREATE UNIQUE INDEX uq_courier_handover_orders_active ON public.courier_handover_orders (store_id, order_id) WHERE active;
CREATE INDEX idx_courier_handover_orders_order ON public.courier_handover_orders (store_id, order_id);

CREATE TABLE public.courier_debt_writeoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  courier_id uuid NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (char_length(trim(reason)) > 0 AND char_length(reason) <= 500),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT courier_debt_writeoffs_courier_id_fkey FOREIGN KEY (store_id, courier_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT courier_debt_writeoffs_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_courier_debt_writeoffs_courier ON public.courier_debt_writeoffs (store_id, courier_id);
CREATE INDEX idx_courier_debt_writeoffs_actor ON public.courier_debt_writeoffs (store_id, actor_id);

-- Status path: waiting_owner -> confirmed, waiting_owner|confirmed -> reopened. Nothing else changes; no delete.
CREATE FUNCTION public.trg_courier_handovers_status_path()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND ((OLD.status = 'waiting_owner' AND NEW.status = 'confirmed')
       OR (OLD.status IN ('waiting_owner', 'confirmed') AND NEW.status = 'reopened'))
     AND (to_jsonb(NEW) - ARRAY['status', 'confirmed_by', 'confirmed_at', 'reopened_by', 'reopened_at', 'reopen_reason'])
       = (to_jsonb(OLD) - ARRAY['status', 'confirmed_by', 'confirmed_at', 'reopened_by', 'reopened_at', 'reopen_reason'])
     AND (OLD.confirmed_at IS NULL OR (NEW.confirmed_at = OLD.confirmed_at AND NEW.confirmed_by = OLD.confirmed_by)) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A courier hand-over changes only from waiting to confirmed or reopened' USING ERRCODE = 'ST142';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_courier_handovers_status_path() FROM PUBLIC, anon, authenticated, store_api;

-- A hand-over's order rows change only once: active true -> false, when the hand-over is reopened.
CREATE FUNCTION public.trg_courier_handover_orders_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.active AND NOT NEW.active
     AND (to_jsonb(NEW) - 'active') = (to_jsonb(OLD) - 'active')
     AND EXISTS (SELECT 1 FROM public.courier_handovers h WHERE h.id = NEW.handover_id AND h.status = 'reopened') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A hand-over order changes only when its hand-over is reopened' USING ERRCODE = 'ST142';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_courier_handover_orders_guard() FROM PUBLIC, anon, authenticated, store_api;

CREATE FUNCTION public.trg_courier_debt_writeoffs_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'courier_debt_writeoffs rows are written once and never changed' USING ERRCODE = 'ST144';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_courier_debt_writeoffs_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.courier_handovers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.courier_handovers FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.courier_handovers TO authenticated, store_api;
GRANT ALL ON TABLE public.courier_handovers TO service_role;
CREATE POLICY "CourierHandovers: admin read" ON public.courier_handovers
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.courier_handovers
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.courier_handovers AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_courier_handovers_status_path BEFORE UPDATE OR DELETE ON public.courier_handovers
  FOR EACH ROW EXECUTE FUNCTION public.trg_courier_handovers_status_path();
CREATE TRIGGER trg_courier_handovers_guard_store_id BEFORE UPDATE ON public.courier_handovers
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_courier_handovers_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.courier_handovers
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.courier_handover_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.courier_handover_orders FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.courier_handover_orders TO authenticated, store_api;
GRANT ALL ON TABLE public.courier_handover_orders TO service_role;
CREATE POLICY "CourierHandoverOrders: admin read" ON public.courier_handover_orders
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.courier_handover_orders
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.courier_handover_orders AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_courier_handover_orders_guard BEFORE UPDATE OR DELETE ON public.courier_handover_orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_courier_handover_orders_guard();
CREATE TRIGGER trg_courier_handover_orders_guard_store_id BEFORE UPDATE ON public.courier_handover_orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_courier_handover_orders_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.courier_handover_orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.courier_debt_writeoffs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.courier_debt_writeoffs FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.courier_debt_writeoffs TO authenticated, store_api;
GRANT ALL ON TABLE public.courier_debt_writeoffs TO service_role;
CREATE POLICY "CourierDebtWriteoffs: admin read" ON public.courier_debt_writeoffs
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.courier_debt_writeoffs
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.courier_debt_writeoffs AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_courier_debt_writeoffs_append_only BEFORE UPDATE OR DELETE ON public.courier_debt_writeoffs
  FOR EACH ROW EXECUTE FUNCTION public.trg_courier_debt_writeoffs_append_only();
CREATE TRIGGER trg_courier_debt_writeoffs_guard_store_id BEFORE UPDATE ON public.courier_debt_writeoffs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_courier_debt_writeoffs_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.courier_debt_writeoffs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
