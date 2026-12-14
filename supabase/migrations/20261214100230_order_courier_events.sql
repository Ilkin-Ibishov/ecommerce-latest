-- S4 WP1 (docs/archive/design-notes/s4-stock-flows.md §1, rules §3 Q6): units of an online order that are "with the courier"
-- after a cancel at courier_assigned, a refusal at delivery or refused lines at delivery. Stock comes back only when
-- the shop receives them; the owner marks the rest not returned (the courier owes line total x units / quantity)
-- and may waive what is owed with a note. One append-only event per step, so the loss report knows who and when.
--   out           units handed to the courier that did not reach the customer (quantity)
--   received      units the shop took back; movement_id is the customer_return movement (quantity)
--   not_returned  units the courier did not bring back; amount is what the courier owes (quantity, amount)
--   waived        the owner waived what was owed; amount and a note (no quantity)
-- Only the S4 functions write it (SECURITY DEFINER); clients read it, owner only. Starts empty, so it applies the
-- same way to an empty database and to one with rows.
-- Also record_courier_out: writes the 'out' events of a cancel after assignment, a refusal or refused lines at
-- delivery, called by set_order_status (20261214100500). Internal: no client role may execute it.
CREATE TABLE public.order_courier_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  order_id uuid NOT NULL,
  item_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('out', 'received', 'not_returned', 'waived')),
  quantity integer,
  amount numeric(10,2),
  note text,
  movement_id uuid,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_order_courier_events_quantity CHECK (
    (kind = 'waived' AND quantity IS NULL) OR (kind <> 'waived' AND quantity > 0)),
  CONSTRAINT chk_order_courier_events_amount CHECK (
    (kind IN ('not_returned', 'waived')) = (amount IS NOT NULL) AND (amount IS NULL OR amount >= 0)),
  CONSTRAINT chk_order_courier_events_note CHECK (kind <> 'waived' OR char_length(trim(note)) > 0),
  CONSTRAINT chk_order_courier_events_movement CHECK ((kind = 'received') = (movement_id IS NOT NULL)),
  CONSTRAINT order_courier_events_order_id_fkey FOREIGN KEY (store_id, order_id)
    REFERENCES public.orders(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_courier_events_item_id_fkey FOREIGN KEY (store_id, item_id)
    REFERENCES public.order_items(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_courier_events_movement_id_fkey FOREIGN KEY (store_id, movement_id)
    REFERENCES public.stock_movements(store_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_courier_events_actor_id_fkey FOREIGN KEY (store_id, actor_id)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_order_courier_events_item ON public.order_courier_events (item_id, kind);
CREATE INDEX idx_order_courier_events_order ON public.order_courier_events (order_id);
CREATE INDEX idx_order_courier_events_store_created ON public.order_courier_events (store_id, created_at);
CREATE INDEX idx_order_courier_events_movement ON public.order_courier_events (movement_id) WHERE movement_id IS NOT NULL;
CREATE INDEX idx_order_courier_events_actor ON public.order_courier_events (store_id, actor_id);

-- Append-only: a correction is a new event, never an edit.
CREATE FUNCTION public.trg_order_courier_events_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'order_courier_events rows are written once and never changed' USING ERRCODE = 'ST075';
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_order_courier_events_append_only() FROM PUBLIC, anon, authenticated, store_api;

-- RLS as order_item_costs (20261213210300): owner read, store_api read in its store, store isolation, no client writes.
ALTER TABLE public.order_courier_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_courier_events FROM anon, authenticated, store_api;
GRANT SELECT ON TABLE public.order_courier_events TO authenticated, store_api;
GRANT ALL ON TABLE public.order_courier_events TO service_role;
CREATE POLICY "OrderCourierEvents: admin read" ON public.order_courier_events
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY store_api_scope ON public.order_courier_events
  FOR SELECT TO store_api USING (store_id = (SELECT public.current_store_id()));
CREATE POLICY store_isolation ON public.order_courier_events AS RESTRICTIVE
  FOR ALL TO anon, authenticated, store_api
  USING (store_id = (SELECT public.current_store_id()))
  WITH CHECK (store_id = (SELECT public.current_store_id()));
-- Sorts before the store guards, so any update or delete reports ST075.
CREATE TRIGGER trg_order_courier_events_append_only BEFORE UPDATE OR DELETE ON public.order_courier_events
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_courier_events_append_only();
CREATE TRIGGER trg_order_courier_events_guard_store_id BEFORE UPDATE ON public.order_courier_events
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_order_courier_events_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.order_courier_events
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

-- Per order line: units out, received and not returned, units still with the courier, what is owed and waived.
-- security_invoker, so a reader sees only the events RLS lets them read.
CREATE VIEW public.order_courier_balances WITH (security_invoker = true) AS
SELECT
  e.store_id,
  e.order_id,
  e.item_id,
  oi.product_title_snapshot,
  oi.variant_title_snapshot,
  oi.sku_snapshot,
  oi.quantity AS line_quantity,
  oi.line_total,
  (COALESCE(sum(e.quantity) FILTER (WHERE e.kind = 'out'), 0))::integer AS out_quantity,
  (COALESCE(sum(e.quantity) FILTER (WHERE e.kind = 'received'), 0))::integer AS received_quantity,
  (COALESCE(sum(e.quantity) FILTER (WHERE e.kind = 'not_returned'), 0))::integer AS not_returned_quantity,
  (COALESCE(sum(e.quantity) FILTER (WHERE e.kind = 'out'), 0)
    - COALESCE(sum(e.quantity) FILTER (WHERE e.kind IN ('received', 'not_returned')), 0))::integer AS outstanding_quantity,
  (COALESCE(sum(e.amount) FILTER (WHERE e.kind = 'not_returned'), 0)
    - COALESCE(sum(e.amount) FILTER (WHERE e.kind = 'waived'), 0))::numeric(12,2) AS owed_amount,
  (COALESCE(sum(e.amount) FILTER (WHERE e.kind = 'waived'), 0))::numeric(12,2) AS waived_amount,
  max(e.created_at) AS last_event_at
FROM public.order_courier_events e
JOIN public.order_items oi ON oi.id = e.item_id
GROUP BY e.store_id, e.order_id, e.item_id, oi.product_title_snapshot, oi.variant_title_snapshot, oi.sku_snapshot,
  oi.quantity, oi.line_total;

REVOKE ALL ON public.order_courier_balances FROM anon, authenticated, store_api;
GRANT SELECT ON public.order_courier_balances TO authenticated, store_api, service_role;

-- p_refused NULL: every unit of every tracked line. Otherwise the listed lines: each on the order, tracked, listed
-- once, with a whole quantity from 1 to the line's quantity (ST071).
CREATE FUNCTION public.record_courier_out(p_order_id uuid, p_store_id uuid, p_actor_id uuid, p_refused jsonb)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF p_refused IS NULL THEN
    INSERT INTO public.order_courier_events (store_id, order_id, item_id, kind, quantity, actor_id)
    SELECT p_store_id, p_order_id, l.item_id, 'out', l.quantity, p_actor_id
    FROM public.order_item_variants(p_order_id) AS l
    WHERE l.track_stock
    ORDER BY l.item_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
  END IF;

  IF jsonb_typeof(p_refused) IS DISTINCT FROM 'array'
     OR EXISTS (
       SELECT 1
       FROM jsonb_array_elements(p_refused) AS e
       LEFT JOIN public.order_item_variants(p_order_id) AS l
         ON jsonb_typeof(e) = 'object' AND l.item_id::text = e->>'item_id'
       WHERE l.item_id IS NULL
          OR NOT l.track_stock
          OR CASE WHEN jsonb_typeof(e->'quantity') = 'number'
               THEN (e->'quantity')::numeric <> trunc((e->'quantity')::numeric)
                 OR (e->'quantity')::numeric NOT BETWEEN 1 AND l.quantity
               ELSE true END)
     OR (SELECT count(*) <> count(DISTINCT e->>'item_id') FROM jsonb_array_elements(p_refused) AS e) THEN
    RAISE EXCEPTION 'Refused lines must be tracked lines of order %, each once, with 1 to the line quantity', p_order_id
      USING ERRCODE = 'ST071';
  END IF;

  INSERT INTO public.order_courier_events (store_id, order_id, item_id, kind, quantity, actor_id)
  SELECT p_store_id, p_order_id, l.item_id, 'out', (e->>'quantity')::integer, p_actor_id
  FROM jsonb_array_elements(p_refused) AS e
  JOIN public.order_item_variants(p_order_id) AS l ON l.item_id::text = e->>'item_id'
  ORDER BY l.item_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_courier_out(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated, store_api, service_role;
