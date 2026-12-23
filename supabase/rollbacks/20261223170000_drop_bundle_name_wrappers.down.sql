-- Rollback of 20261223170000_drop_bundle_name_wrappers.sql: the wrappers as in 20261223160100_bundle_function_names.sql.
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
