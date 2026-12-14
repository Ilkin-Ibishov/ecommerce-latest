-- S9 (rules §4, design note §1): every call staff make to a customer about an order. Append-only: a wrong entry is
-- followed by a new call, never edited. Only log_order_call (20261214180600) writes it. Owner and seller read it.
-- Starts empty, so it applies the same way to an empty database and to one with rows.
CREATE TABLE public.order_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('answered', 'no_answer')),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  called_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_calls_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_calls_called_by_fkey FOREIGN KEY (store_id, called_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_order_calls_order ON public.order_calls (order_id, created_at);
CREATE INDEX idx_order_calls_called_by ON public.order_calls (store_id, called_by);

CREATE FUNCTION public.trg_order_calls_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'order_calls rows are written once and never changed' USING ERRCODE = 'OR009';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_order_calls_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.order_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_calls FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.order_calls TO authenticated, store_api;
GRANT ALL ON TABLE public.order_calls TO service_role;
CREATE POLICY "OrderCalls: staff and admin read" ON public.order_calls
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users AS u
                 WHERE u.id = (SELECT auth.uid()) AND u.role IN ('admin', 'staff')));
CREATE POLICY store_api_scope ON public.order_calls
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.order_calls AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_order_calls_append_only BEFORE UPDATE OR DELETE ON public.order_calls
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_calls_append_only();
CREATE TRIGGER trg_order_calls_guard_store_id BEFORE UPDATE ON public.order_calls
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_calls_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_calls
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
