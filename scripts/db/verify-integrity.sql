-- S4 AC 25: run by scripts/db/rebuild.mjs after the pgTAP tests and again after the API tests.
-- verify_stock_integrity runs as store_api and reads one store (the one in request.jwt.claims), so this checks each
-- store under its own claims and fails when any store reports a row. It prints at most 20 rows per store.
DO $verify$
DECLARE
  v_store record;
  v_row record;
  v_count integer;
  v_total integer := 0;
BEGIN
  FOR v_store IN SELECT s.id FROM public.stores s ORDER BY s.id LOOP
    PERFORM set_config('request.jwt.claims',
      json_build_object('role', 'store_api', 'store_id', v_store.id)::text, true);
    SELECT count(*) INTO v_count FROM public.verify_stock_integrity();
    IF v_count > 0 THEN
      v_total := v_total + v_count;
      FOR v_row IN SELECT i.* FROM public.verify_stock_integrity() i ORDER BY i.check_name, i.variant_id LIMIT 20 LOOP
        RAISE WARNING 'store %: % on variant % (%): expected %, actual %. %', v_store.id, v_row.check_name,
          v_row.variant_id, v_row.sku, v_row.expected_value, v_row.actual_value, v_row.details;
      END LOOP;
    END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_total > 0 THEN
    RAISE EXCEPTION 'verify_stock_integrity reported % row(s)', v_total;
  END IF;
  RAISE NOTICE 'verify_stock_integrity: no rows in any store';
END
$verify$;
