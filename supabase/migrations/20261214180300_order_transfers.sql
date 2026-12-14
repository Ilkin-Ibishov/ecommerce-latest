-- S9 (rules §4 and §6, design note §1): a card-to-card transfer ("kartdan karta") a customer paid in advance for an
-- order. It is a payment mark, not a status: the courier collects the order total less the transfers that count.
-- Rows are kept; the only change is one void by the owner with a reason (a wrong entry), after which the row is
-- frozen. Only record_order_transfer and void_order_transfer (20261214180700) write it. Owner and seller read it.
-- No card number is stored (rules §6). Starts empty, so it applies the same way to an empty database and to one with rows.
CREATE TABLE public.order_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  CONSTRAINT chk_order_transfers_void CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL)
    OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND char_length(trim(void_reason)) > 0
        AND char_length(void_reason) <= 500)),
  CONSTRAINT order_transfers_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_transfers_recorded_by_fkey FOREIGN KEY (store_id, recorded_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_transfers_voided_by_fkey FOREIGN KEY (store_id, voided_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_order_transfers_order ON public.order_transfers (order_id, created_at);
CREATE INDEX idx_order_transfers_store_created ON public.order_transfers (store_id, created_at);
CREATE INDEX idx_order_transfers_recorded_by ON public.order_transfers (store_id, recorded_by);
CREATE INDEX idx_order_transfers_voided_by ON public.order_transfers (store_id, voided_by) WHERE voided_by IS NOT NULL;

-- No delete. The only update sets the three void columns once; everything else stays as written.
CREATE FUNCTION public.trg_order_transfers_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'order_transfers rows are never deleted' USING ERRCODE = 'OR009';
  END IF;
  IF OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'Transfer % is already void', OLD.id USING ERRCODE = 'OR007';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.store_id IS DISTINCT FROM OLD.store_id
     OR NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.note IS DISTINCT FROM OLD.note OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.voided_at IS NULL THEN
    RAISE EXCEPTION 'order_transfers rows only change by one void' USING ERRCODE = 'OR009';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_order_transfers_guard() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.order_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_transfers FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.order_transfers TO authenticated, store_api;
GRANT ALL ON TABLE public.order_transfers TO service_role;
CREATE POLICY "OrderTransfers: staff and admin read" ON public.order_transfers
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users AS u
                 WHERE u.id = (SELECT auth.uid()) AND u.role IN ('admin', 'staff')));
CREATE POLICY store_api_scope ON public.order_transfers
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.order_transfers AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_order_transfers_guard BEFORE UPDATE OR DELETE ON public.order_transfers
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_transfers_guard();
CREATE TRIGGER trg_order_transfers_guard_store_id BEFORE UPDATE ON public.order_transfers
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_transfers_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_transfers
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
