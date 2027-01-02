-- #959 (docs/design-notes/earn-02.md): the settle list names the carrier who collected the cash.
-- courier_orders_to_settle: latest body from 20270102131000.
-- A carrier change whose first old_user_id is null recorded no collector, so the previous match stays.
-- Signature, security and grants stay.
-- Applies to an empty database and to one with rows: function only.
-- Rollback: supabase/rollbacks/20270102131400_courier_settle_unknown_collector.down.sql
CREATE OR REPLACE FUNCTION public.courier_orders_to_settle(p_courier_id uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_start timestamptz;
  v_role_of text;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['counter.view']);
  -- #494 (Q-12): a seller who carried orders hands over like a courier.
  SELECT u.role INTO v_role_of FROM public.users u WHERE u.id = p_courier_id AND u.store_id = v_store;
  IF v_role_of IS NULL OR v_role_of NOT IN ('courier', 'staff') THEN
    RAISE EXCEPTION 'Not a courier or seller of this store' USING ERRCODE = 'ST141';
  END IF;
  SELECT c.closed_at INTO v_start FROM public.cash_closes c WHERE c.store_id = v_store AND c.kind = 'start';
  IF v_start IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(x ORDER BY x.delivered_at, x.order_id)
    FROM (
      SELECT o.id AS order_id, o.customer_name, o.customer_phone, o.total_azn, m.paid_by_transfer,
        public.order_delivered_at(o.id) AS delivered_at, public.courier_order_due(o.id) AS due
      FROM public.orders o
      JOIN public.order_marks m ON m.order_id = o.id
      WHERE o.store_id = v_store AND o.status = 'delivered'::public.order_status
        AND (
          CASE WHEN EXISTS (
            SELECT 1 FROM public.sale_attribution_changes c
            WHERE c.store_id = o.store_id AND c.entity_type = 'order'
              AND c.entity_id = o.id AND c.field = 'carrier'
          ) AND (
            SELECT c.old_user_id FROM public.sale_attribution_changes c
            WHERE c.store_id = o.store_id AND c.entity_type = 'order'
              AND c.entity_id = o.id AND c.field = 'carrier'
            ORDER BY c.changed_at, c.id LIMIT 1
          ) IS NOT NULL THEN p_courier_id = (
            SELECT c.old_user_id FROM public.sale_attribution_changes c
            WHERE c.store_id = o.store_id AND c.entity_type = 'order'
              AND c.entity_id = o.id AND c.field = 'carrier'
            ORDER BY c.changed_at, c.id LIMIT 1
          )
          ELSE (o.courier_id = p_courier_id OR o.carrier_user_id = p_courier_id
             OR (v_role_of = 'courier' AND o.courier_id IS NULL AND o.carrier_user_id IS NULL AND NOT o.is_pickup))
          END
        )
        -- A service or post order has no courier's cash; one paid at hand-over (pickup_payments) is already counted.
        AND COALESCE(o.delivery_kind, 'own_courier') = 'own_courier'
        AND NOT EXISTS (SELECT 1 FROM public.pickup_payments pp WHERE pp.store_id = o.store_id AND pp.order_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM public.courier_handover_orders ho WHERE ho.order_id = o.id AND ho.active)
    ) x
    WHERE x.delivered_at >= v_start AND x.due > 0), '[]'::jsonb);
END;
$function$;
COMMENT ON FUNCTION public.courier_orders_to_settle(uuid, uuid) IS 'perm:counter.view';
