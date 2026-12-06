-- T2 PR 8b: the report RPCs read only the request's store, whatever role calls them (design note §11).
-- They are SECURITY INVOKER today, which for service_role means RLS is bypassed and every store is read.
-- Making store_api their owner and SECURITY DEFINER runs the body as store_api (NOBYPASSRLS): the
-- store_api_scope policies then filter every table the body touches to current_store_id() (the JWT claim for
-- store_api callers, the x-store-id header for service_role). No body changes. A service_role call
-- without the header now reads nothing (current_store_id() is NULL), which is the safe failure.
-- Unqualified names on purpose (see PR 4c: invariants match on the qualified form).

GRANT store_api TO postgres;
GRANT USAGE ON SCHEMA extensions TO store_api;
-- Postgres requires the new owner to hold CREATE on the function's schema; held only for the ALTERs below.
GRANT CREATE ON SCHEMA public TO store_api;

ALTER FUNCTION get_dead_stock_signals(p_days integer) SECURITY DEFINER;
ALTER FUNCTION get_dead_stock_signals(p_days integer) OWNER TO store_api;
ALTER FUNCTION get_low_stock_signals(p_search text, p_status text) SECURITY DEFINER;
ALTER FUNCTION get_low_stock_signals(p_search text, p_status text) OWNER TO store_api;
ALTER FUNCTION get_margin_report(p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_category_id uuid) SECURITY DEFINER;
ALTER FUNCTION get_margin_report(p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_category_id uuid) OWNER TO store_api;
ALTER FUNCTION get_reorder_suggestions(p_window_days integer, p_target_days integer, p_min_sales integer) SECURITY DEFINER;
ALTER FUNCTION get_reorder_suggestions(p_window_days integer, p_target_days integer, p_min_sales integer) OWNER TO store_api;
ALTER FUNCTION verify_stock_integrity() SECURITY DEFINER;
ALTER FUNCTION verify_stock_integrity() OWNER TO store_api;
ALTER FUNCTION get_dashboard_summary(p_from timestamp with time zone, p_to timestamp with time zone, p_compare_from timestamp with time zone, p_compare_to timestamp with time zone, p_tz text) SECURITY DEFINER;
ALTER FUNCTION get_dashboard_summary(p_from timestamp with time zone, p_to timestamp with time zone, p_compare_from timestamp with time zone, p_compare_to timestamp with time zone, p_tz text) OWNER TO store_api;
ALTER FUNCTION get_store_metrics_orders(p_from timestamp with time zone, p_to timestamp with time zone) SECURITY DEFINER;
ALTER FUNCTION get_store_metrics_orders(p_from timestamp with time zone, p_to timestamp with time zone) OWNER TO store_api;

REVOKE CREATE ON SCHEMA public FROM store_api;
