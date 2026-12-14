-- S11 returns (docs/archive/tasks/s11-returns.md, design note s11-returns §1, rules §5): a customer return of a till sale or
-- an online order, its lines and its refunds.
--   customer_returns         one row per return. status: posted (moved stock and money), needs_owner (a seller's
--                            return waiting; nothing moved), rejected (the owner said no, with a reason). The only
--                            change ever made is needs_owner -> posted or rejected, once (ST161).
--   customer_return_lines    what came back: the sale line (line_no) or order item, units, reason and the refund for
--                            those units. Written once, never changed.
--   customer_return_refunds  the money, one row per method: cash, card, card_to_card (money out of the box or the
--                            bank) or debt (the customer's debt lowered, no money). Written when the return posts.
--                            The till close (S7) subtracts cash, the money page (S8) card and card_to_card.
-- Only the S11 SECURITY DEFINER functions write these tables (20261216110300). Owner and seller read them, the
-- seller only the returns they made; a courier reads none. Starts empty: the same on an empty database and on one
-- with rows.
CREATE TABLE public.customer_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  return_number bigint NOT NULL,
  source text NOT NULL CHECK (source IN ('counter_sale', 'order')),
  sale_id uuid,
  order_id uuid,
  status text NOT NULL CHECK (status IN ('posted', 'needs_owner', 'rejected')),
  refund_total numeric(12,2) NOT NULL CHECK (refund_total >= 0),
  fee_refund numeric(10,2) NOT NULL DEFAULT 0 CHECK (fee_refund >= 0),
  order_method text CHECK (order_method IN ('cash', 'card_to_card')),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  request_key text NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 200),
  payload_hash text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  resolved_by uuid,
  resolved_at timestamptz,
  reject_reason text,
  CONSTRAINT chk_customer_returns_source CHECK (
    (source = 'counter_sale' AND sale_id IS NOT NULL AND order_id IS NULL AND order_method IS NULL AND fee_refund = 0)
    OR (source = 'order' AND order_id IS NOT NULL AND sale_id IS NULL AND order_method IS NOT NULL)),
  CONSTRAINT chk_customer_returns_status CHECK (
    (status = 'posted' AND posted_at IS NOT NULL AND reject_reason IS NULL)
    OR (status = 'needs_owner' AND posted_at IS NULL AND resolved_at IS NULL AND resolved_by IS NULL
        AND reject_reason IS NULL)
    OR (status = 'rejected' AND posted_at IS NULL AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL
        AND char_length(trim(reject_reason)) > 0 AND char_length(reject_reason) <= 500)),
  CONSTRAINT customer_returns_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT customer_returns_number_key UNIQUE (store_id, return_number),
  CONSTRAINT customer_returns_request_key UNIQUE (store_id, request_key),
  CONSTRAINT customer_returns_sale_id_fkey FOREIGN KEY (store_id, sale_id)
    REFERENCES public.counter_sales(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_returns_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_returns_created_by_fkey FOREIGN KEY (store_id, created_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_returns_resolved_by_fkey FOREIGN KEY (store_id, resolved_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_customer_returns_store_created ON public.customer_returns (store_id, created_at DESC);
CREATE INDEX idx_customer_returns_sale ON public.customer_returns (store_id, sale_id) WHERE sale_id IS NOT NULL;
CREATE INDEX idx_customer_returns_order ON public.customer_returns (store_id, order_id) WHERE order_id IS NOT NULL;
CREATE INDEX idx_customer_returns_created_by ON public.customer_returns (store_id, created_by);
CREATE INDEX idx_customer_returns_resolved_by ON public.customer_returns (store_id, resolved_by)
  WHERE resolved_by IS NOT NULL;
CREATE INDEX idx_customer_returns_waiting ON public.customer_returns (store_id, created_at)
  WHERE status = 'needs_owner';

CREATE TABLE public.customer_return_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  return_id uuid NOT NULL,
  line_no integer,
  order_item_id uuid,
  variant_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  reason text NOT NULL CHECK (reason IN ('change_of_mind', 'faulty', 'damaged')),
  refund_amount numeric(12,2) NOT NULL CHECK (refund_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_customer_return_lines_ref CHECK ((line_no IS NULL) <> (order_item_id IS NULL)),
  CONSTRAINT customer_return_lines_return_id_fkey FOREIGN KEY (store_id, return_id)
    REFERENCES public.customer_returns(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_return_lines_order_item_id_fkey FOREIGN KEY (store_id, order_item_id)
    REFERENCES public.order_items(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_return_lines_variant_id_fkey FOREIGN KEY (store_id, variant_id)
    REFERENCES public.product_variants(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_customer_return_lines_return ON public.customer_return_lines (return_id);
CREATE INDEX idx_customer_return_lines_order_item ON public.customer_return_lines (store_id, order_item_id)
  WHERE order_item_id IS NOT NULL;
CREATE INDEX idx_customer_return_lines_variant ON public.customer_return_lines (store_id, variant_id);
CREATE INDEX idx_customer_return_lines_store_return ON public.customer_return_lines (store_id, return_id);

CREATE TABLE public.customer_return_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  return_id uuid NOT NULL,
  method text NOT NULL CHECK (method IN ('cash', 'card', 'card_to_card', 'debt')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_return_refunds_method_key UNIQUE (return_id, method),
  CONSTRAINT customer_return_refunds_return_id_fkey FOREIGN KEY (store_id, return_id)
    REFERENCES public.customer_returns(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_customer_return_refunds_store_created ON public.customer_return_refunds (store_id, created_at);
CREATE INDEX idx_customer_return_refunds_store_return ON public.customer_return_refunds (store_id, return_id);

-- A return changes once (needs_owner -> posted or rejected) and only in its status columns; lines and refunds never.
CREATE FUNCTION public.trg_customer_returns_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_returns rows are never deleted' USING ERRCODE = 'ST161';
  END IF;
  IF OLD.status <> 'needs_owner' OR NEW.status NOT IN ('posted', 'rejected')
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.store_id IS DISTINCT FROM OLD.store_id
     OR NEW.return_number IS DISTINCT FROM OLD.return_number OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.sale_id IS DISTINCT FROM OLD.sale_id OR NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.refund_total IS DISTINCT FROM OLD.refund_total OR NEW.fee_refund IS DISTINCT FROM OLD.fee_refund
     OR NEW.order_method IS DISTINCT FROM OLD.order_method OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.request_key IS DISTINCT FROM OLD.request_key OR NEW.payload_hash IS DISTINCT FROM OLD.payload_hash
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'A return is never edited; a waiting return is approved or rejected once' USING ERRCODE = 'ST161';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_customer_returns_guard() FROM PUBLIC, anon, authenticated, store_api;

CREATE FUNCTION public.trg_customer_return_rows_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION '% rows are written once and never changed', TG_TABLE_NAME USING ERRCODE = 'ST161';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_customer_return_rows_append_only() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_customer_returns_guard BEFORE UPDATE OR DELETE ON public.customer_returns
  FOR EACH ROW EXECUTE FUNCTION public.trg_customer_returns_guard();
CREATE TRIGGER trg_customer_returns_guard_store_id BEFORE UPDATE ON public.customer_returns
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_customer_returns_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.customer_returns
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_customer_return_lines_guard_store_id BEFORE UPDATE ON public.customer_return_lines
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_customer_return_refunds_guard_store_id BEFORE UPDATE ON public.customer_return_refunds
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_customer_return_lines_append_only BEFORE UPDATE OR DELETE ON public.customer_return_lines
  FOR EACH ROW EXECUTE FUNCTION public.trg_customer_return_rows_append_only();
CREATE TRIGGER trg_customer_return_lines_store_api_guard BEFORE INSERT OR DELETE OR UPDATE
  ON public.customer_return_lines FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_customer_return_refunds_append_only BEFORE UPDATE OR DELETE ON public.customer_return_refunds
  FOR EACH ROW EXECUTE FUNCTION public.trg_customer_return_rows_append_only();
CREATE TRIGGER trg_customer_return_refunds_store_api_guard BEFORE INSERT OR DELETE OR UPDATE
  ON public.customer_return_refunds FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.customer_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_return_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_return_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_returns FROM anon, authenticated, store_api;
REVOKE ALL ON TABLE public.customer_return_lines FROM anon, authenticated, store_api;
REVOKE ALL ON TABLE public.customer_return_refunds FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.customer_returns TO authenticated, store_api;
GRANT SELECT ON TABLE public.customer_return_lines TO authenticated, store_api;
GRANT SELECT ON TABLE public.customer_return_refunds TO authenticated, store_api;
GRANT ALL ON TABLE public.customer_returns TO service_role;
GRANT ALL ON TABLE public.customer_return_lines TO service_role;
GRANT ALL ON TABLE public.customer_return_refunds TO service_role;

-- Owner reads all; a seller reads the returns they made (rules §1 roles: sellers see their own till work).
CREATE POLICY "CustomerReturns: admin and own staff read" ON public.customer_returns
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (created_by = (SELECT auth.uid()) AND EXISTS (
    SELECT 1 FROM public.users AS u WHERE u.id = (SELECT auth.uid()) AND u.role = 'staff')));
CREATE POLICY store_api_scope ON public.customer_returns
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.customer_returns AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));

CREATE POLICY "CustomerReturnLines: read with the return" ON public.customer_return_lines
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.customer_returns AS r WHERE r.id = return_id));
CREATE POLICY store_api_scope ON public.customer_return_lines
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.customer_return_lines AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));

CREATE POLICY "CustomerReturnRefunds: read with the return" ON public.customer_return_refunds
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.customer_returns AS r WHERE r.id = return_id));
CREATE POLICY store_api_scope ON public.customer_return_refunds
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.customer_return_refunds AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
