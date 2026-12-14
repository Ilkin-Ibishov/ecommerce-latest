-- S4 audit fixes (counts, cost and proof), findings 1, 2 and 4: the two internal helpers that post_stocktake calls,
-- stocktake_check_uncounted (…150300) and stocktake_apply_costs (…150400), stay closed to every client role and are
-- granted to service_role, as the repo's rule for SECURITY DEFINER functions asks (security-definer-service-role-
-- privileges). post_stocktake runs as their owner, so it needs no grant to call them.
GRANT EXECUTE ON FUNCTION public.stocktake_check_uncounted(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.stocktake_apply_costs(uuid, jsonb) TO service_role;
