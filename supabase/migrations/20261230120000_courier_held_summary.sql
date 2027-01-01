-- What every courier (and a seller who carried orders) still holds for delivered orders, in one call. The Today and
-- money screens asked courier_orders_to_settle once per courier. The rules stay in that function; this only adds up
-- its answer. Applies to an empty database and to one with rows (no data is changed).
CREATE FUNCTION public.courier_held_summary(p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['counter.view']);
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('courier_id', x.courier_id, 'full_name', x.full_name, 'total', x.total,
        'orders', x.orders, 'oldest', x.oldest) ORDER BY x.total DESC, x.full_name, x.courier_id)
    FROM (
      SELECT c.courier_id, c.full_name, sum((o.value ->> 'due')::numeric) AS total, count(*) AS orders,
        min((o.value ->> 'delivered_at')::timestamptz) AS oldest
      FROM public.courier_cash_debts(public.default_store_id()) c
      CROSS JOIN LATERAL jsonb_array_elements(public.courier_orders_to_settle(c.courier_id, p_session_user)) o
      GROUP BY c.courier_id, c.full_name
    ) x), '[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.courier_held_summary(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.courier_held_summary(uuid) TO service_role;
COMMENT ON FUNCTION public.courier_held_summary(uuid) IS 'perm:counter.view';
