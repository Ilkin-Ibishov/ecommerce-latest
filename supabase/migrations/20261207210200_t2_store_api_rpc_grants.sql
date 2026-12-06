-- T2 PR 4c: RPCs callable by store_api, and store-aware reports.
-- Reports (stock signals, margin, reorder, integrity check) become SECURITY INVOKER: for store_api
-- the RLS policies then filter every table they read to the caller's store, with no body change.
-- service_role keeps seeing everything. Write RPCs stay SECURITY DEFINER; the write guard trigger and the
-- composite foreign keys keep them inside one store. EXCLUDED on purpose: next_store_counter (takes a
-- store id argument), the OTP and Auth-lookup functions (PR 6 / API thread), handle_new_user, triggers.
-- Names are unqualified on purpose (migrations run with public on the search path).

ALTER FUNCTION public.get_dead_stock_signals(p_days integer) SECURITY INVOKER;
ALTER FUNCTION public.get_low_stock_signals(p_search text, p_status text) SECURITY INVOKER;
ALTER FUNCTION public.get_margin_report(p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_category_id uuid) SECURITY INVOKER;
ALTER FUNCTION public.get_reorder_suggestions(p_window_days integer, p_target_days integer, p_min_sales integer) SECURITY INVOKER;
ALTER FUNCTION public.verify_stock_integrity() SECURITY INVOKER;

GRANT EXECUTE ON FUNCTION admin_duplicate_product(p_product_id uuid) TO store_api;
GRANT EXECUTE ON FUNCTION admin_reorder_brands(p_ids uuid[]) TO store_api;
GRANT EXECUTE ON FUNCTION admin_save_bundle(p_bundle_id uuid, p_name text, p_bundle_price numeric, p_is_active boolean, p_actor_id uuid, p_lines jsonb) TO store_api;
GRANT EXECUTE ON FUNCTION admin_save_category(p_category_id uuid, p_slug text, p_icon_url text, p_parent_id uuid, p_translations jsonb) TO store_api;
GRANT EXECUTE ON FUNCTION admin_save_product(p_product_id uuid, p_actor_id uuid, p_payload jsonb) TO store_api;
GRANT EXECUTE ON FUNCTION counter_sale_json(p_id uuid) TO store_api;
GRANT EXECUTE ON FUNCTION create_reservation(p_variant_id uuid, p_quantity numeric, p_customer_name text, p_customer_phone text, p_agreed_price numeric, p_paid_amount numeric, p_hold_type text, p_notes text, p_expires_at timestamp with time zone, p_actor_id uuid, p_reservation_number text) TO store_api;
GRANT EXECUTE ON FUNCTION decrement_order_stock(p_order_id uuid, p_lines jsonb, p_actor_id uuid) TO store_api;
GRANT EXECUTE ON FUNCTION find_auth_user_id_by_email(p_email text) TO store_api;
GRANT EXECUTE ON FUNCTION fulfil_reservation(p_reservation_id uuid, p_actor_id uuid, p_final_payment numeric) TO store_api;
GRANT EXECUTE ON FUNCTION get_dashboard_summary(p_from timestamp with time zone, p_to timestamp with time zone, p_compare_from timestamp with time zone, p_compare_to timestamp with time zone, p_tz text) TO store_api;
GRANT EXECUTE ON FUNCTION get_dead_stock_signals(p_days integer) TO store_api;
GRANT EXECUTE ON FUNCTION get_low_stock_signals(p_search text, p_status text) TO store_api;
GRANT EXECUTE ON FUNCTION get_margin_report(p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_category_id uuid) TO store_api;
GRANT EXECUTE ON FUNCTION get_reorder_suggestions(p_window_days integer, p_target_days integer, p_min_sales integer) TO store_api;
GRANT EXECUTE ON FUNCTION get_store_metrics_orders(p_from timestamp with time zone, p_to timestamp with time zone) TO store_api;
GRANT EXECUTE ON FUNCTION post_counter_sale(p_sale jsonb, p_payload_hash text, p_session_user uuid) TO store_api;
GRANT EXECUTE ON FUNCTION post_goods_receipt(p_receipt_id uuid, p_actor_id uuid) TO store_api;
GRANT EXECUTE ON FUNCTION post_pending_counter_sale(p_id uuid, p_session_user uuid) TO store_api;
GRANT EXECUTE ON FUNCTION post_stocktake(p_stocktake_id uuid, p_actor_id uuid) TO store_api;
GRANT EXECUTE ON FUNCTION rebuild_on_hand(p_variant_id uuid) TO store_api;
GRANT EXECUTE ON FUNCTION recompute_variant_cost(p_variant_id uuid, p_from_date timestamp with time zone) TO store_api;
GRANT EXECUTE ON FUNCTION record_reservation_payment(p_reservation_id uuid, p_amount numeric, p_actor_id uuid) TO store_api;
GRANT EXECUTE ON FUNCTION reverse_goods_receipt(p_receipt_id uuid, p_actor_id uuid, p_reason text) TO store_api;
GRANT EXECUTE ON FUNCTION set_order_delivery_fee(p_actor uuid, p_order uuid, p_fee numeric) TO store_api;
GRANT EXECUTE ON FUNCTION set_order_status(p_order uuid, p_status public.order_status, p_actor uuid) TO store_api;
GRANT EXECUTE ON FUNCTION set_user_role(p_actor uuid, p_user uuid, p_role text) TO store_api;
GRANT EXECUTE ON FUNCTION update_reservation_price(p_reservation_id uuid, p_agreed_price numeric, p_actor_id uuid) TO store_api;
GRANT EXECUTE ON FUNCTION verify_stock_integrity() TO store_api;
GRANT EXECUTE ON FUNCTION void_counter_sale(p_id uuid, p_reason text, p_session_user uuid) TO store_api;
