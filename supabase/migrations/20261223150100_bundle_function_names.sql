-- #447: the bundle functions get names that fit any shop (AGENTS.md: no identifier named after one customer's
-- industry). ALTER FUNCTION ... RENAME keeps each body, signature, SECURITY DEFINER, search_path, grants, REVOKEs and
-- 'perm:' comment as they are:
--   save_gift_box(uuid, uuid, jsonb)                   -> save_bundle
--   gift_box_max_boxes(uuid)                           -> bundle_max_boxes
--   break_gift_boxes(uuid, integer, text, uuid)        -> break_bundles
-- plpgsql resolves a called function by name when it runs, so plan_assembly_batch, the one body that calls
-- gift_box_max_boxes, is replaced with the new name (body from 20261221110900_rbac_assembly_functions.sql, only that
-- call changes).
-- The API on the test server is deployed by hand after a merge, so for a while it still calls save_gift_box and
-- break_gift_boxes. Two thin wrappers keep those names working until the API that calls the new names is deployed
-- everywhere; a later migration drops them (follow-up issue named in the PR). They run as the caller (service_role
-- only) and carry no 'perm:' comment, so the renamed function still does every check. No rows change: applies the
-- same to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261223150100_bundle_function_names.down.sql

ALTER FUNCTION public.save_gift_box(uuid, uuid, jsonb) RENAME TO save_bundle;
ALTER FUNCTION public.gift_box_max_boxes(uuid) RENAME TO bundle_max_boxes;
ALTER FUNCTION public.break_gift_boxes(uuid, integer, text, uuid) RENAME TO break_bundles;
-- The rename keeps each 'perm:' comment; stated again so the migrations read the same as the database.
COMMENT ON FUNCTION public.save_bundle(uuid, uuid, jsonb) IS 'perm:products.manage';
COMMENT ON FUNCTION public.break_bundles(uuid, integer, text, uuid) IS 'perm:stock.adjust';

-- plan_assembly_batch: source 20261221110900_rbac_assembly_functions.sql; calls bundle_max_boxes.
CREATE OR REPLACE FUNCTION public.plan_assembly_batch(p_box_product_id uuid, p_planned integer, p_ready_by date, p_assignee_id uuid, p_note text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_box_variant uuid;
  v_part record;
  v_short jsonb := '[]'::jsonb;
  v_max integer;
  v_n integer;
  v_number text;
  v_id uuid;
BEGIN
  PERFORM public.assert_row_in_store('products', p_box_product_id);
  PERFORM public.require_permission(p_actor_id, ARRAY['stock.adjust']);
  IF p_planned IS NULL OR p_planned < 1 OR p_planned > 10000 THEN
    RAISE EXCEPTION 'Plan 1 to 10000 boxes' USING ERRCODE = 'ST130';
  END IF;
  IF p_assignee_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.users u WHERE u.id = p_assignee_id AND u.store_id = v_store AND u.role IN ('admin', 'staff')) THEN
    RAISE EXCEPTION 'The person who prepares the batch must be the owner or a seller' USING ERRCODE = 'ST130';
  END IF;
  SELECT pv.id INTO v_box_variant
  FROM public.products p JOIN public.product_variants pv ON pv.product_id = p.id
  WHERE p.id = p_box_product_id AND p.kind = 'bundle';
  IF v_box_variant IS NULL OR NOT EXISTS (SELECT 1 FROM public.bundle_parts bp WHERE bp.box_product_id = p_box_product_id) THEN
    RAISE EXCEPTION 'Gift box not found or has no parts' USING ERRCODE = 'ST016';
  END IF;

  -- Lock the stocked parts in id order (the same order everywhere, so two plans cannot deadlock), then check all.
  PERFORM 1 FROM public.product_variants pv
  WHERE pv.id IN (SELECT bp.variant_id FROM public.bundle_parts bp WHERE bp.box_product_id = p_box_product_id)
    AND pv.track_stock
  ORDER BY pv.id FOR UPDATE;
  FOR v_part IN
    SELECT bp.variant_id, bp.quantity, bp.line_no,
      pv.on_hand - COALESCE((SELECT sum(r.quantity) FROM public.reservations r
                             WHERE r.variant_id = bp.variant_id AND r.status = 'active'), 0) AS available
    FROM public.bundle_parts bp JOIN public.product_variants pv ON pv.id = bp.variant_id
    WHERE bp.box_product_id = p_box_product_id AND pv.track_stock
    ORDER BY bp.line_no
  LOOP
    IF v_part.available < v_part.quantity * p_planned THEN
      v_short := v_short || jsonb_build_object('variant_id', v_part.variant_id, 'need', v_part.quantity * p_planned,
                                               'available', GREATEST(v_part.available, 0));
    END IF;
  END LOOP;
  IF jsonb_array_length(v_short) > 0 THEN
    v_max := public.bundle_max_boxes(p_box_product_id);
    RAISE EXCEPTION 'Not enough parts for % boxes', p_planned USING ERRCODE = 'ST132',
      DETAIL = jsonb_build_object('max_boxes', v_max, 'short', v_short)::text;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('assembly_batch:' || v_store::text, 0));
  SELECT COALESCE(max(substring(ab.batch_number FROM 4)::integer), 0) + 1 INTO v_n
  FROM public.assembly_batches ab WHERE ab.store_id = v_store;
  v_number := 'QB-' || v_n;
  INSERT INTO public.assembly_batches (store_id, batch_number, box_product_id, box_variant_id, planned, ready_by,
                                       assignee_id, note, created_by)
  VALUES (v_store, v_number, p_box_product_id, v_box_variant, p_planned, p_ready_by, p_assignee_id,
          NULLIF(trim(COALESCE(p_note, '')), ''), p_actor_id)
  RETURNING id INTO v_id;

  PERFORM set_config('app.assembly_write', 'on', true);
  INSERT INTO public.reservations (store_id, reservation_number, variant_id, quantity, customer_name, customer_phone,
                                   hold_type, status, agreed_price, paid_amount, notes, created_by, assembly_batch_id)
  SELECT v_store, v_number || '-' || bp.line_no, bp.variant_id, bp.quantity * p_planned, '', '',
         'assembly', 'active', 0, 0, v_number, p_actor_id, v_id
  FROM public.bundle_parts bp JOIN public.product_variants pv ON pv.id = bp.variant_id
  WHERE bp.box_product_id = p_box_product_id AND pv.track_stock;
  PERFORM set_config('app.assembly_write', 'off', true);
  RETURN public.assembly_batch_json(v_id);
END;
$function$;
COMMENT ON FUNCTION public.plan_assembly_batch(uuid, integer, date, uuid, text, uuid) IS 'perm:stock.adjust';

-- Compatibility for the API deployed before #447 (drop once every API calls the new names).
CREATE FUNCTION public.save_gift_box(p_product_id uuid, p_actor_id uuid, p_payload jsonb)
 RETURNS uuid
 LANGUAGE sql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
  SELECT public.save_bundle(p_product_id, p_actor_id, p_payload);
$function$;
REVOKE ALL ON FUNCTION public.save_gift_box(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.save_gift_box(uuid, uuid, jsonb) TO service_role;
COMMENT ON FUNCTION public.save_gift_box(uuid, uuid, jsonb) IS NULL;

CREATE FUNCTION public.break_gift_boxes(p_box_product_id uuid, p_boxes integer, p_note text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
  SELECT public.break_bundles(p_box_product_id, p_boxes, p_note, p_actor_id);
$function$;
REVOKE ALL ON FUNCTION public.break_gift_boxes(uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.break_gift_boxes(uuid, integer, text, uuid) TO service_role;
COMMENT ON FUNCTION public.break_gift_boxes(uuid, integer, text, uuid) IS NULL;
