-- Supabase Advisor 0011 "Function Search Path Mutable": pin search_path on 37 public functions.
-- Behaviour-preserving: public stays first, extensions (unaccent, pg_trgm) stay resolvable, pg_temp last.
-- Existing bodies already qualify auth.* and other schemas.

alter function public.chk_counter_sale_payments_sum() set search_path = public, extensions, pg_temp;
alter function public.chk_counter_sales_has_payments() set search_path = public, extensions, pg_temp;
alter function public.counter_sale_json(uuid) set search_path = public, extensions, pg_temp;
alter function public.decrement_order_stock(uuid,jsonb,uuid) set search_path = public, extensions, pg_temp;
alter function public.decrement_stock_safe(uuid,numeric,uuid,text) set search_path = public, extensions, pg_temp;
alter function public.enforce_role_immutability() set search_path = public, extensions, pg_temp;
alter function public.fn_update_search_text() set search_path = public, extensions, pg_temp;
alter function public.fulfil_reservation(uuid,uuid,numeric) set search_path = public, extensions, pg_temp;
alter function public.get_dead_stock_signals(integer) set search_path = public, extensions, pg_temp;
alter function public.get_low_stock_signals(text,text) set search_path = public, extensions, pg_temp;
alter function public.get_margin_report(timestamp with time zone,timestamp with time zone,uuid) set search_path = public, extensions, pg_temp;
alter function public.get_reorder_suggestions(integer,integer,integer) set search_path = public, extensions, pg_temp;
alter function public.handle_new_user() set search_path = public, extensions, pg_temp;
alter function public.increment_stock(uuid,numeric,uuid,text) set search_path = public, extensions, pg_temp;
alter function public.post_counter_sale(jsonb,text,uuid) set search_path = public, extensions, pg_temp;
alter function public.post_goods_receipt(uuid,uuid) set search_path = public, extensions, pg_temp;
alter function public.post_pending_counter_sale(uuid,uuid) set search_path = public, extensions, pg_temp;
alter function public.post_stocktake(uuid,uuid) set search_path = public, extensions, pg_temp;
alter function public.rebuild_on_hand(uuid) set search_path = public, extensions, pg_temp;
alter function public.recompute_variant_cost(uuid,timestamp with time zone) set search_path = public, extensions, pg_temp;
alter function public.reverse_goods_receipt(uuid,uuid,text) set search_path = public, extensions, pg_temp;
alter function public.search_products(text,text) set search_path = public, extensions, pg_temp;
alter function public.set_product_stock_safe(uuid,numeric,uuid,text,text) set search_path = public, extensions, pg_temp;
alter function public.set_updated_at() set search_path = public, extensions, pg_temp;
alter function public.set_variant_stock_safe(uuid,numeric,uuid,text,text) set search_path = public, extensions, pg_temp;
alter function public.trg_apply_stock_movement() set search_path = public, extensions, pg_temp;
alter function public.trg_capture_stocktake_line_snapshot() set search_path = public, extensions, pg_temp;
alter function public.trg_counter_sale_payments_immutable() set search_path = public, extensions, pg_temp;
alter function public.trg_guard_staff_price_update() set search_path = public, extensions, pg_temp;
alter function public.trg_guard_stocktake_lines_track_stock() set search_path = public, extensions, pg_temp;
alter function public.trg_guard_track_stock_change() set search_path = public, extensions, pg_temp;
alter function public.trg_guard_variant_on_hand_update() set search_path = public, extensions, pg_temp;
alter function public.trg_guard_variant_uom_immutable() set search_path = public, extensions, pg_temp;
alter function public.trg_stock_movements_immutable() set search_path = public, extensions, pg_temp;
alter function public.update_product_search_vector() set search_path = public, extensions, pg_temp;
alter function public.verify_stock_integrity() set search_path = public, extensions, pg_temp;
alter function public.void_counter_sale(uuid,text,uuid) set search_path = public, extensions, pg_temp;
