-- #506: the store's working calendar and the delivery window, in Asia/Baku. Functions only, no data changes.
-- Settings (store_settings): delivery_cutoff_time 'HH:MM', 15:00 when unset; delivery_working_days, ISO weekdays
-- '1,2,3,4,5' (Monday is 1), all seven when unset. A value of another form counts as unset.
-- The weekday and day checks run with the caller's rights: order_marks calls them for the signed-in team member, and
-- schema_security.test.sql allows no new SECURITY DEFINER function to client roles.
-- Rollback: supabase/rollbacks/20261223090200_delivery_window_functions.down.sql
CREATE FUNCTION public.delivery_cutoff_time(p_store uuid)
RETURNS time LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT COALESCE((SELECT s.value::time FROM public.store_settings AS s
                   WHERE s.store_id = p_store AND s.key = 'delivery_cutoff_time'
                     AND s.value ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'), time '15:00');
$function$;

CREATE FUNCTION public.delivery_working_weekdays(p_store uuid)
RETURNS integer[] LANGUAGE sql STABLE SET search_path TO '' AS $function$
  SELECT COALESCE((SELECT string_to_array(s.value, ',')::integer[] FROM public.store_settings AS s
                   WHERE s.store_id = p_store AND s.key = 'delivery_working_days'
                     AND s.value ~ '^[1-7](,[1-7])*$'), ARRAY[1,2,3,4,5,6,7]);
$function$;

CREATE FUNCTION public.is_delivery_working_day(p_store uuid, p_day date)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $function$
  SELECT extract(isodow FROM p_day)::integer = ANY (public.delivery_working_weekdays(p_store))
     AND NOT EXISTS (SELECT 1 FROM public.delivery_closed_days AS c WHERE c.store_id = p_store AND c.day = p_day);
$function$;

-- How many orders hold a slot on a day. A cancelled order gives its place back.
CREATE FUNCTION public.delivery_slot_taken(p_store uuid, p_slot uuid, p_day date)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT count(*) FROM public.orders AS o
  WHERE o.store_id = p_store AND o.delivery_slot_id = p_slot AND o.promised_from = p_day
    AND o.status <> 'cancelled'::public.order_status;
$function$;

-- The base day is the first working day from today, or from tomorrow at or after the cutoff. The window is the base
-- day plus eta_min_days and plus eta_max_days, in working days. A method without days promises nothing
-- (promised_* NULL); its earliest day is the base day. No row when the method is not the store's.
CREATE FUNCTION public.compute_delivery_window(p_store uuid, p_method uuid, p_placed_at timestamptz)
RETURNS TABLE(earliest date, promised_from date, promised_to date)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 1 SET search_path TO '' AS $function$
  WITH start AS (
    SELECT l.t::date + (l.t::time >= public.delivery_cutoff_time(p_store))::integer AS day,
           public.delivery_working_weekdays(p_store) AS weekdays
    FROM (SELECT p_placed_at AT TIME ZONE 'Asia/Baku' AS t) AS l
  ), work AS (
    SELECT g.day::date AS day, row_number() OVER (ORDER BY g.day) - 1 AS n
    FROM start AS s, generate_series(s.day, s.day + 500, interval '1 day') AS g(day)
    WHERE extract(isodow FROM g.day)::integer = ANY (s.weekdays)
      AND NOT EXISTS (SELECT 1 FROM public.delivery_closed_days AS c WHERE c.store_id = p_store AND c.day = g.day::date)
  )
  SELECT (SELECT w.day FROM work AS w WHERE w.n = COALESCE(m.eta_min_days, 0)),
         (SELECT w.day FROM work AS w WHERE w.n = m.eta_min_days),
         (SELECT w.day FROM work AS w WHERE w.n = m.eta_max_days)
  FROM public.delivery_methods AS m
  WHERE m.id = p_method AND m.store_id = p_store;
$function$;

-- What checkout and the phone-order form show: the window of each switched-on method, for an order placed now.
CREATE FUNCTION public.delivery_method_windows()
RETURNS TABLE(method_id uuid, promised_from date, promised_to date)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 10 SET search_path TO '' AS $function$
  SELECT m.id, w.promised_from, w.promised_to
  FROM public.delivery_methods AS m
  CROSS JOIN LATERAL public.compute_delivery_window(m.store_id, m.id, now()) AS w
  WHERE m.store_id = public.default_store_id() AND m.is_active;
$function$;

-- The days a customer can choose for a method, up to today + 30, with the store's slots of that kind. Today's slots
-- that have started are left out, and so is a day with no slot left. slots is NULL when the store has none.
CREATE FUNCTION public.delivery_day_options(p_method uuid)
RETURNS TABLE(day date, slots jsonb)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 31 SET search_path TO '' AS $function$
  WITH base AS (
    SELECT m.store_id, m.is_pickup, w.earliest, l.t::date AS today, l.t::time AS clock,
           EXISTS (SELECT 1 FROM public.delivery_slots AS s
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
    WHERE s.store_id = d.store_id AND s.is_pickup = d.is_pickup
      AND (d.day > d.today OR s.start_time > d.clock)
  ) AS o ON true
  WHERE NOT d.has_slots OR o.slots IS NOT NULL
  ORDER BY d.day;
$function$;

REVOKE ALL ON FUNCTION public.delivery_cutoff_time(uuid) FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON FUNCTION public.delivery_working_weekdays(uuid) FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON FUNCTION public.is_delivery_working_day(uuid, date) FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON FUNCTION public.delivery_slot_taken(uuid, uuid, date) FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON FUNCTION public.compute_delivery_window(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON FUNCTION public.delivery_method_windows() FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON FUNCTION public.delivery_day_options(uuid) FROM PUBLIC, anon, authenticated, store_api;
-- order_marks (security_invoker) calls the day check for the signed-in reader; the last two are for the API.
GRANT EXECUTE ON FUNCTION public.delivery_working_weekdays(uuid) TO service_role, store_api, authenticated;
GRANT EXECUTE ON FUNCTION public.is_delivery_working_day(uuid, date) TO service_role, store_api, authenticated;
GRANT EXECUTE ON FUNCTION public.delivery_method_windows() TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.delivery_day_options(uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.delivery_cutoff_time(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.delivery_slot_taken(uuid, uuid, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.compute_delivery_window(uuid, uuid, timestamptz) TO service_role;
