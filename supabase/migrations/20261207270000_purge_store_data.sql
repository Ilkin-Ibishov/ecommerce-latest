-- Per-store hard delete (design note store-deletion-retention): removes every row of one store after its retention window.
-- Callable only by the service role, only for a store that is already suspended or archived, never for the default store.
-- Tables are found by their store_id column so a future tenant table is covered without editing this function.
-- Ledger and draft guards and foreign keys are skipped for this transaction only (session_replication_role = replica).
CREATE FUNCTION public.purge_store_data(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  c_default_store constant uuid := '00000000-0000-4000-8000-000000000001';
  v_status text;
  v_table text;
  v_count bigint;
  v_result jsonb := '{}'::jsonb;
BEGIN
  IF p_store_id IS NULL THEN
    RAISE EXCEPTION 'store_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_store_id = c_default_store THEN
    RAISE EXCEPTION 'the default store cannot be purged' USING ERRCODE = '42501';
  END IF;
  SELECT s.status INTO v_status FROM public.stores AS s WHERE s.id = p_store_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'store not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status NOT IN ('suspended', 'archived') THEN
    RAISE EXCEPTION 'store must be suspended before it is purged (status %)', v_status USING ERRCODE = '55000';
  END IF;

  PERFORM pg_catalog.set_config('session_replication_role', 'replica', true);
  FOR v_table IN
    SELECT c.relname::text
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute AS a ON a.attrelid = c.oid AND a.attname = 'store_id' AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'stores'
    ORDER BY c.relname
  LOOP
    EXECUTE pg_catalog.format('DELETE FROM public.%I WHERE store_id = $1', v_table) USING p_store_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count > 0 THEN
      v_result := v_result || pg_catalog.jsonb_build_object(v_table, v_count);
    END IF;
  END LOOP;
  PERFORM pg_catalog.set_config('session_replication_role', 'origin', true);

  UPDATE public.stores SET status = 'archived' WHERE id = p_store_id;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_store_data(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_store_data(uuid) TO service_role;
