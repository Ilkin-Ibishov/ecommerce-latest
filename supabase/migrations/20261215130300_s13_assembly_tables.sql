-- S13 gift boxes (design note §Data, rules §11): preparing boxes in batches and breaking them back into parts.
--   assembly_batches: one batch of one box (planned, confirmed, lost, ready by, who prepares it, open/closed/cancelled).
--   assembly_confirms: each "k boxes ready" step, with the unit cost the boxes came in at; an idempotency key per
--     batch makes a double tap count once.
--   assembly_losses: parts damaged while preparing, written off from the batch's reservation.
--   assembly_breaks: boxes broken back into parts by the owner, with the box cost out, the parts value in and the loss.
-- Written only through the S13 functions (service role); clients read their store's rows. Rows in the confirm, loss
-- and break tables are never changed. Start empty: the same on an empty database and on one with rows.
CREATE TABLE public.assembly_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  batch_number text NOT NULL,
  box_product_id uuid NOT NULL,
  box_variant_id uuid NOT NULL,
  planned integer NOT NULL,
  confirmed integer NOT NULL DEFAULT 0,
  lost integer NOT NULL DEFAULT 0,
  ready_by date,
  assignee_id uuid,
  note text,
  status text NOT NULL DEFAULT 'open',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_by uuid,
  closed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_assembly_batches_status CHECK (status IN ('open', 'closed', 'cancelled')),
  CONSTRAINT chk_assembly_batches_planned CHECK (planned BETWEEN 1 AND 10000),
  CONSTRAINT chk_assembly_batches_counts CHECK (confirmed >= 0 AND lost >= 0 AND confirmed + lost <= planned),
  CONSTRAINT chk_assembly_batches_closed CHECK ((status = 'open') = (closed_at IS NULL)),
  CONSTRAINT chk_assembly_batches_cancel_empty CHECK (status <> 'cancelled' OR confirmed = 0),
  CONSTRAINT assembly_batches_store_id_id_key UNIQUE (store_id, id),
  CONSTRAINT assembly_batches_store_number_key UNIQUE (store_id, batch_number),
  CONSTRAINT assembly_batches_box_fkey FOREIGN KEY (store_id, box_product_id)
    REFERENCES public.products(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT assembly_batches_box_variant_fkey FOREIGN KEY (store_id, box_variant_id)
    REFERENCES public.product_variants(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT assembly_batches_created_by_fkey FOREIGN KEY (store_id, created_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT assembly_batches_assignee_fkey FOREIGN KEY (store_id, assignee_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT assembly_batches_closed_by_fkey FOREIGN KEY (store_id, closed_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_assembly_batches_box ON public.assembly_batches (store_id, box_product_id, status);
CREATE INDEX idx_assembly_batches_created_by ON public.assembly_batches (store_id, created_by);
CREATE INDEX idx_assembly_batches_assignee ON public.assembly_batches (store_id, assignee_id);
CREATE INDEX idx_assembly_batches_closed_by ON public.assembly_batches (store_id, closed_by);
CREATE INDEX idx_assembly_batches_box_variant ON public.assembly_batches (store_id, box_variant_id);

CREATE TABLE public.assembly_confirms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  batch_id uuid NOT NULL,
  boxes integer NOT NULL,
  unit_cost numeric(12,4) NOT NULL,
  idempotency_key text NOT NULL,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_assembly_confirms_boxes CHECK (boxes > 0),
  CONSTRAINT chk_assembly_confirms_cost CHECK (unit_cost >= 0),
  CONSTRAINT chk_assembly_confirms_key CHECK (char_length(idempotency_key) BETWEEN 1 AND 100),
  CONSTRAINT assembly_confirms_batch_key UNIQUE (batch_id, idempotency_key),
  CONSTRAINT assembly_confirms_batch_fkey FOREIGN KEY (store_id, batch_id)
    REFERENCES public.assembly_batches(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT assembly_confirms_actor_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_assembly_confirms_actor ON public.assembly_confirms (store_id, actor_id);

CREATE TABLE public.assembly_losses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  batch_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  quantity integer NOT NULL,
  note text,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_assembly_losses_quantity CHECK (quantity > 0),
  CONSTRAINT assembly_losses_batch_fkey FOREIGN KEY (store_id, batch_id)
    REFERENCES public.assembly_batches(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT assembly_losses_variant_fkey FOREIGN KEY (store_id, variant_id)
    REFERENCES public.product_variants(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT assembly_losses_actor_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_assembly_losses_batch ON public.assembly_losses (store_id, batch_id);
CREATE INDEX idx_assembly_losses_variant ON public.assembly_losses (store_id, variant_id);
CREATE INDEX idx_assembly_losses_actor ON public.assembly_losses (store_id, actor_id);

CREATE TABLE public.assembly_breaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  box_product_id uuid NOT NULL,
  boxes integer NOT NULL,
  box_cost_out numeric(12,2) NOT NULL,
  parts_value_in numeric(12,2) NOT NULL,
  loss numeric(12,2) NOT NULL,
  note text,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_assembly_breaks_boxes CHECK (boxes > 0),
  CONSTRAINT chk_assembly_breaks_loss CHECK (loss = box_cost_out - parts_value_in),
  CONSTRAINT assembly_breaks_box_fkey FOREIGN KEY (store_id, box_product_id)
    REFERENCES public.products(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT assembly_breaks_actor_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_assembly_breaks_box ON public.assembly_breaks (store_id, box_product_id);
CREATE INDEX idx_assembly_breaks_actor ON public.assembly_breaks (store_id, actor_id);

CREATE FUNCTION public.trg_assembly_rows_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION '% rows are written once and never changed', TG_TABLE_NAME USING ERRCODE = 'ST062';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_assembly_rows_immutable() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.assembly_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.assembly_batches FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.assembly_batches TO authenticated, store_api;
GRANT ALL ON TABLE public.assembly_batches TO service_role;
CREATE POLICY "assembly_batches: admin read" ON public.assembly_batches
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.assembly_batches
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.assembly_batches AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_assembly_batches_guard_store_id BEFORE UPDATE ON public.assembly_batches
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_assembly_batches_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.assembly_batches
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

ALTER TABLE public.assembly_confirms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.assembly_confirms FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.assembly_confirms TO authenticated, store_api;
GRANT ALL ON TABLE public.assembly_confirms TO service_role;
CREATE POLICY "assembly_confirms: admin read" ON public.assembly_confirms
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.assembly_confirms
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.assembly_confirms AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_assembly_confirms_guard_store_id BEFORE UPDATE ON public.assembly_confirms
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_assembly_confirms_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.assembly_confirms
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_assembly_confirms_immutable BEFORE UPDATE OR DELETE ON public.assembly_confirms
  FOR EACH ROW EXECUTE FUNCTION public.trg_assembly_rows_immutable();

ALTER TABLE public.assembly_losses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.assembly_losses FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.assembly_losses TO authenticated, store_api;
GRANT ALL ON TABLE public.assembly_losses TO service_role;
CREATE POLICY "assembly_losses: admin read" ON public.assembly_losses
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.assembly_losses
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.assembly_losses AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_assembly_losses_guard_store_id BEFORE UPDATE ON public.assembly_losses
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_assembly_losses_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.assembly_losses
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_assembly_losses_immutable BEFORE UPDATE OR DELETE ON public.assembly_losses
  FOR EACH ROW EXECUTE FUNCTION public.trg_assembly_rows_immutable();

ALTER TABLE public.assembly_breaks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.assembly_breaks FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.assembly_breaks TO authenticated, store_api;
GRANT ALL ON TABLE public.assembly_breaks TO service_role;
CREATE POLICY "assembly_breaks: admin read" ON public.assembly_breaks
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.assembly_breaks
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.assembly_breaks AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_assembly_breaks_guard_store_id BEFORE UPDATE ON public.assembly_breaks
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_assembly_breaks_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.assembly_breaks
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_assembly_breaks_immutable BEFORE UPDATE OR DELETE ON public.assembly_breaks
  FOR EACH ROW EXECUTE FUNCTION public.trg_assembly_rows_immutable();
