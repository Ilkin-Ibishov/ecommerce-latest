-- Issue #738 (DB-05): scope admin_reorder_brands locking, counts, and update to the caller's store.
-- Previously, FOR UPDATE locked every tenant's brand_entries rows and count(*) counted all stores,
-- so reordering brands failed with ST018 once a second store had any brand.
-- Uses public.current_store_id() (fails closed to NULL when no store context is present, raising ST018).
-- Source: 20261207210100_t2_store_row_asserts_admin_rpcs.sql:467-503.
-- Signature, SECURITY DEFINER, SET search_path TO '', owner, and grants are unchanged.
-- No data changes: applies the same way to an empty database and to one with rows.

CREATE OR REPLACE FUNCTION public.admin_reorder_brands(p_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid := public.current_store_id();
  v_expected_count integer;
  v_matched_count integer;
BEGIN
  PERFORM public.assert_rows_in_store('brand_entries', p_ids);
  IF p_ids IS NULL OR array_length(p_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Brand ID list must not be empty' USING ERRCODE = 'ST018';
  END IF;

  IF (SELECT count(DISTINCT u) FROM unnest(p_ids) AS u) <> array_length(p_ids, 1) THEN
    RAISE EXCEPTION 'Duplicate brand IDs are not allowed' USING ERRCODE = 'ST018';
  END IF;

  PERFORM 1 FROM public.brand_entries be
  WHERE be.store_id = v_store_id
  ORDER BY be.id
  FOR UPDATE;

  SELECT count(*) INTO v_expected_count
  FROM public.brand_entries be
  WHERE be.store_id = v_store_id;

  SELECT count(*) INTO v_matched_count
  FROM public.brand_entries be
  WHERE be.store_id = v_store_id
    AND be.id = ANY(p_ids);

  IF v_matched_count <> array_length(p_ids, 1) OR v_expected_count <> array_length(p_ids, 1) THEN
    RAISE EXCEPTION 'Brand IDs must match all existing brands' USING ERRCODE = 'ST018';
  END IF;

  UPDATE public.brand_entries AS be
  SET sort_order = ord.pos - 1,
      updated_at = now()
  FROM unnest(p_ids) WITH ORDINALITY AS ord(id, pos)
  WHERE be.id = ord.id
    AND be.store_id = v_store_id;
END;
$function$;
