-- A store can already hold numbers of the new form (GR-2026-0001), typed in before the counter existed. The counter starts
-- at 1, met them, and its step was rolled back with the failed insert, so the store could never make a receipt again.
-- Now a used number is passed over. No existing row is written.
-- Rollback: supabase/rollbacks/20261223110300_receipt_number_skips_used.down.sql
CREATE OR REPLACE FUNCTION public.next_goods_receipt_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_year text := to_char(now() AT TIME ZONE 'Asia/Baku', 'YYYY');
  v_next text;
  v_number text;
BEGIN
  LOOP
    v_next := public.next_store_counter(v_store, 'goods_receipt_' || v_year)::text;
    -- lpad cuts a longer text, so the 10,000th receipt of a year must not go through a fixed length of 4.
    v_number := 'GR-' || v_year || '-' || lpad(v_next, greatest(4, length(v_next)), '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.goods_receipts r WHERE r.store_id = v_store AND r.receipt_number = v_number);
  END LOOP;
  RETURN v_number;
END;
$function$;
