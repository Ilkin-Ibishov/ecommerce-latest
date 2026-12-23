-- #617: the days a customer can choose list hours only when the store has switched them on, and only the hours that
-- start more than the store's lead time from now (120 minutes by default). Latest body: 20261223090200. The start is
-- compared as a day and time, so a late-evening order also skips tomorrow's early hours. A full slot stays listed.
-- Function only, no data changes; signature and grants unchanged.
-- Rollback: supabase/rollbacks/20261223140100_delivery_day_options_slots_switch.down.sql (the 20261223090200 body).
CREATE OR REPLACE FUNCTION public.delivery_day_options(p_method uuid)
RETURNS TABLE(day date, slots jsonb)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 31 SET search_path TO '' AS $function$
  WITH base AS (
    SELECT m.store_id, m.is_pickup, w.earliest, l.t::date AS today,
           l.t + make_interval(mins => public.delivery_slot_lead_minutes(m.store_id)) AS first_start,
           public.delivery_slots_enabled(m.store_id)
             AND EXISTS (SELECT 1 FROM public.delivery_slots AS s
                         WHERE s.store_id = m.store_id AND s.is_pickup = m.is_pickup) AS has_slots
    FROM public.delivery_methods AS m
    CROSS JOIN LATERAL public.compute_delivery_window(m.store_id, m.id, now()) AS w
    CROSS JOIN (SELECT now() AT TIME ZONE 'Asia/Baku' AS t) AS l
    WHERE m.id = p_method AND m.store_id = public.default_store_id() AND m.is_active
  ), days AS (
    SELECT g.day::date AS day, b.*
    FROM base AS b, generate_series(b.earliest, b.today + 30, interval '1 day') AS g(day)
    WHERE public.is_delivery_working_day(b.store_id, g.day::date)
  )
  SELECT d.day, o.slots
  FROM days AS d
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object(
             'id', s.id, 'start', to_char(s.start_time, 'HH24:MI'), 'end', to_char(s.end_time, 'HH24:MI'),
             'full', s.capacity IS NOT NULL AND public.delivery_slot_taken(s.store_id, s.id, d.day) >= s.capacity
           ) ORDER BY s.start_time, s.end_time) AS slots
    FROM public.delivery_slots AS s
    WHERE d.has_slots AND s.store_id = d.store_id AND s.is_pickup = d.is_pickup
      AND d.day + s.start_time > d.first_start
  ) AS o ON true
  WHERE NOT d.has_slots OR o.slots IS NOT NULL
  ORDER BY d.day;
$function$;
