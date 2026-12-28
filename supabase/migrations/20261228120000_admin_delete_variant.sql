-- #785 US-5: delete a variant that has no history. Refuses the default variant (ST219) and a variant with history
-- (ST224). order_items.variant_id is ON DELETE SET NULL, so the database would not stop that delete: it is checked
-- here. stock_movements is checked too, because its cost rows cascade and are append-only, which would answer first
-- with their own code. variant_cost_corrections is checked too: it cascades, but it records who changed the cost
-- and why, so it is history. Every other history table is ON DELETE RESTRICT and is caught from the DELETE itself; rows
-- that only describe the variant (option values, barcodes, costs, cart lines) cascade.
-- Adds a function only: applies to an empty database and to one with rows.

CREATE FUNCTION public.admin_delete_variant(p_variant_id uuid, p_actor_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_is_default boolean;
BEGIN
  PERFORM public.assert_row_in_store('product_variants', p_variant_id);

  SELECT pv.store_id, pv.is_default INTO v_store, v_is_default
  FROM public.product_variants AS pv
  WHERE pv.id = p_variant_id
  FOR UPDATE;
  IF v_store IS NULL THEN
    RAISE EXCEPTION 'Variant % not found', p_variant_id USING ERRCODE = 'ST002';
  END IF;
  IF v_is_default THEN
    RAISE EXCEPTION 'Variant % is the default', p_variant_id USING ERRCODE = 'ST219';
  END IF;

  IF EXISTS (SELECT 1 FROM public.order_items AS oi WHERE oi.store_id = v_store AND oi.variant_id = p_variant_id)
     OR EXISTS (SELECT 1 FROM public.stock_movements AS sm WHERE sm.store_id = v_store AND sm.variant_id = p_variant_id)
     OR EXISTS (SELECT 1 FROM public.variant_cost_corrections AS cc WHERE cc.store_id = v_store AND cc.variant_id = p_variant_id) THEN
    RAISE EXCEPTION 'Variant % has history', p_variant_id USING ERRCODE = 'ST224';
  END IF;

  BEGIN
    DELETE FROM public.product_variants AS pv
    WHERE pv.store_id = v_store AND pv.id = p_variant_id;
  EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
    RAISE EXCEPTION 'Variant % has history', p_variant_id USING ERRCODE = 'ST224';
  END;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_variant(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_variant(uuid, uuid) TO service_role, store_api;
