-- S4 WP3 (docs/archive/design-notes/s4-stock-flows.md §4, rules §3 loss report, AC 21): where stock went and by whom, for
-- Asia/Baku dates p_from..p_to (both included; the API defaults to this Baku week, Monday to Sunday).
-- One row per (actor_id, kind, reason):
--   till_correction    stocktake_correction movements of a till sale ("there are N"), by the seller
--   stocktake_down/up  stocktake_correction movements of a stocktake, by the owner who posted it
--   write_off          damage_write_off movements, reason = the code before ':' in the note (damaged, lost, expired,
--                      sample_gift, personal_use, decor), 'other' for notes written before S4
--   void               voided till sales on the seller's row (G-S4-6), units of the lines, value the sale amount
--   courier_not_returned, courier_waived   order_courier_events on the courier row (actor_id NULL until S10 puts a
--                      courier on the order, G-S4-6); value = the event amount, units 0 for a waiver
-- Units are whole units moved (absolute), value is the cost kept on each movement (stock_movement_costs.total_cost)
-- or the amount. Movements are dated by posting_date, voids by voided_at, courier events by created_at.
-- Owned by store_api and SECURITY DEFINER like get_margin_report (20261207250100): the store_api_scope policies
-- limit every row to the request's store; a call with no store reads nothing. No data changes.

CREATE FUNCTION public.get_loss_report(p_from date, p_to date)
RETURNS TABLE(actor_id uuid, kind text, reason text, units numeric, value numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH bounds AS (
    SELECT (p_from::timestamp AT TIME ZONE 'Asia/Baku') AS t0,
           ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Baku') AS t1
  ), moves AS (
    SELECT sm.actor_id,
      CASE
        WHEN sm.reason = 'damage_write_off' THEN 'write_off'
        WHEN sm.reference_type = 'counter_sale' THEN 'till_correction'
        WHEN sm.quantity_delta < 0 THEN 'stocktake_down'
        ELSE 'stocktake_up'
      END AS kind,
      CASE WHEN sm.reason = 'damage_write_off' THEN
        CASE WHEN btrim(split_part(COALESCE(sm.note, ''), ':', 1))
                  IN ('damaged', 'lost', 'expired', 'sample_gift', 'personal_use', 'decor')
             THEN btrim(split_part(sm.note, ':', 1)) ELSE 'other' END
      END AS reason,
      abs(sm.quantity_delta) AS units,
      COALESCE(smc.total_cost, 0) AS value
    FROM public.stock_movements sm
    CROSS JOIN bounds b
    LEFT JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
    WHERE sm.posting_date >= b.t0 AND sm.posting_date < b.t1
      AND (sm.reason = 'damage_write_off'
           OR (sm.reason = 'stocktake_correction' AND sm.reference_type IN ('counter_sale', 'stocktake')))
  ), voids AS (
    SELECT cs.cashier_id AS actor_id, 'void'::text AS kind, NULL::text AS reason,
      (SELECT COALESCE(sum(csl.quantity), 0) FROM public.counter_sale_lines csl WHERE csl.sale_id = cs.id)::numeric AS units,
      cs.total_amount AS value
    FROM public.counter_sales cs
    CROSS JOIN bounds b
    WHERE cs.status = 'voided' AND cs.voided_at >= b.t0 AND cs.voided_at < b.t1
  ), courier AS (
    SELECT NULL::uuid AS actor_id,
      CASE WHEN e.kind = 'waived' THEN 'courier_waived' ELSE 'courier_not_returned' END AS kind,
      NULL::text AS reason,
      COALESCE(e.quantity, 0)::numeric AS units,
      e.amount AS value
    FROM public.order_courier_events e
    CROSS JOIN bounds b
    WHERE e.kind IN ('not_returned', 'waived') AND e.created_at >= b.t0 AND e.created_at < b.t1
  ), all_rows AS (
    SELECT m.actor_id, m.kind, m.reason, m.units, m.value FROM moves m
    UNION ALL SELECT v.actor_id, v.kind, v.reason, v.units, v.value FROM voids v
    UNION ALL SELECT c.actor_id, c.kind, c.reason, c.units, c.value FROM courier c
  )
  SELECT a.actor_id, a.kind, a.reason, sum(a.units), sum(a.value)
  FROM all_rows a
  GROUP BY a.actor_id, a.kind, a.reason
  ORDER BY a.actor_id NULLS LAST, a.kind, a.reason NULLS FIRST;
$function$;

REVOKE ALL ON FUNCTION public.get_loss_report(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_loss_report(date, date) TO store_api, service_role;

-- Postgres requires the new owner to hold CREATE on the function's schema; held only for the ALTER below.
GRANT CREATE ON SCHEMA public TO store_api;
ALTER FUNCTION public.get_loss_report(date, date) OWNER TO store_api;
REVOKE CREATE ON SCHEMA public FROM store_api;
