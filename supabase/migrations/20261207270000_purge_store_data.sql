-- Per-store hard delete (design note store-deletion-retention): removes every row of one store after its retention window.
-- Callable only by the service role, only for a store that is already suspended or archived, never for the default store.
-- Tables are found by their store_id column so a future tenant table is covered without editing this function.
-- Ledger and draft guards are switched off for this transaction only (the function owner owns the tables, so no superuser is needed;
-- session_replication_role is not available to it). Foreign keys stay on: tables are emptied child-first.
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
  v_all text[];
  v_remaining text[];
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

  SELECT pg_catalog.array_agg(c.relname::text ORDER BY c.relname) INTO v_all
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_attribute AS a ON a.attrelid = c.oid AND a.attname = 'store_id' AND NOT a.attisdropped
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'stores';
  v_remaining := v_all;

  FOREACH v_table IN ARRAY v_all LOOP
    EXECUTE pg_catalog.format('ALTER TABLE public.%I DISABLE TRIGGER USER', v_table);
  END LOOP;

  WHILE pg_catalog.cardinality(v_remaining) > 0 LOOP
    -- A table is next when no other remaining table has a foreign key to it.
    v_table := NULL;
    SELECT t INTO v_table
    FROM pg_catalog.unnest(v_remaining) AS t
    WHERE NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint AS k
      JOIN pg_catalog.pg_class AS child ON child.oid = k.conrelid
      JOIN pg_catalog.pg_class AS parent ON parent.oid = k.confrelid
      WHERE k.contype = 'f' AND parent.relnamespace = 'public'::regnamespace AND child.relnamespace = 'public'::regnamespace
        AND parent.relname = t AND child.relname <> t AND child.relname = ANY (v_remaining))
    ORDER BY t
    LIMIT 1;
    IF v_table IS NULL THEN
      RAISE EXCEPTION 'foreign key cycle among tenant tables: %', v_remaining USING ERRCODE = '55000';
    END IF;
    EXECUTE pg_catalog.format('DELETE FROM public.%I WHERE store_id = $1', v_table) USING p_store_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count > 0 THEN
      v_result := v_result || pg_catalog.jsonb_build_object(v_table, v_count);
    END IF;
    v_remaining := pg_catalog.array_remove(v_remaining, v_table);
  END LOOP;

  FOREACH v_table IN ARRAY v_all LOOP
    EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE TRIGGER USER', v_table);
  END LOOP;

  UPDATE public.stores SET status = 'archived' WHERE id = p_store_id;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_store_data(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_store_data(uuid) TO service_role;
