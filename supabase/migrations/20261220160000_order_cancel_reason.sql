-- #497 (FR-07, BR-16): every cancel records who made it and, from the owner, why. Kept in its own table, read only by
-- the owner and the server, because a customer reads every column of their own orders (as with order_admin_notes):
-- an owner's reason such as "suspected fraud" must not reach them.
--   order_cancellations: one row per cancelled order (reason 1 to 500 characters or none; cancelled_by_role owner,
--   staff, customer or system; who), written once (ST154).
-- Orders cancelled before this get a row with the role of whoever made the cancel in their history (system when nobody
-- did; the role as it is today), and the reason of a cancel after a failed attempt (#496).
CREATE TABLE public.order_cancellations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  reason text,
  cancelled_by_role text NOT NULL,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_cancellations_reason_check CHECK (reason IS NULL OR char_length(btrim(reason)) BETWEEN 1 AND 500),
  CONSTRAINT order_cancellations_role_check CHECK (cancelled_by_role IN ('owner', 'staff', 'customer', 'system')),
  CONSTRAINT order_cancellations_order_id_key UNIQUE (store_id, order_id),
  CONSTRAINT order_cancellations_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_cancellations_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE FUNCTION public.trg_order_cancellations_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'order_cancellations rows are written once and never changed' USING ERRCODE = 'ST154';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_order_cancellations_append_only() FROM PUBLIC, anon, authenticated, store_api;

ALTER TABLE public.order_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_cancellations FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.order_cancellations TO authenticated, store_api;
GRANT ALL ON TABLE public.order_cancellations TO service_role;
CREATE POLICY "OrderCancellations: admin read" ON public.order_cancellations
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.order_cancellations
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.order_cancellations AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
CREATE TRIGGER trg_order_cancellations_append_only BEFORE UPDATE OR DELETE ON public.order_cancellations
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_cancellations_append_only();
CREATE TRIGGER trg_order_cancellations_guard_store_id BEFORE UPDATE ON public.order_cancellations
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_cancellations_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_cancellations
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

INSERT INTO public.order_cancellations (store_id, order_id, reason, cancelled_by_role, actor_id, created_at)
SELECT o.store_id, o.id,
  (SELECT COALESCE(NULLIF(btrim(c.reason), ''), 'Failed delivery: ' || c.fault)
   FROM public.order_failed_cancels AS c WHERE c.order_id = o.id),
  CASE WHEN h.role IS NULL THEN 'system' WHEN h.role = 'admin' THEN 'owner'
       WHEN h.role = 'customer' THEN 'customer' ELSE 'staff' END,
  CASE WHEN h.role IS NOT NULL THEN h.changed_by END,
  COALESCE(h.changed_at, o.updated_at)
FROM public.orders AS o
LEFT JOIN LATERAL (
  SELECT hh.changed_by, hh.changed_at, u.role
  FROM public.order_status_history AS hh
  LEFT JOIN public.users AS u ON u.id = hh.changed_by AND u.store_id = hh.store_id
  WHERE hh.order_id = o.id AND hh.new_status = 'cancelled'
  ORDER BY hh.changed_at DESC
  LIMIT 1) AS h ON true
WHERE o.status = 'cancelled'::public.order_status;
