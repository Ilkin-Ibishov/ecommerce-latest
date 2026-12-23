-- Goods receipts get sequential numbers: GR-2026-0005, counted per store and year, given when the draft is made.
-- Existing receipts keep their numbers and are not rewritten, so the migration is the same on an empty database and on
-- one with receipts. An API that still sends its own receipt_number keeps working: the default is used only when the
-- column is left out. A deleted draft leaves a gap.
-- Rollback: supabase/rollbacks/20261223110000_receipt_numbers.down.sql

-- SECURITY DEFINER because store_api has no right on store_counters or next_store_counter (20261207210200).
-- It takes no argument, so a caller can only use up a number of their own store.
CREATE FUNCTION public.next_goods_receipt_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_year text := to_char(now() AT TIME ZONE 'Asia/Baku', 'YYYY');
  v_next text;
BEGIN
  v_next := public.next_store_counter(public.default_store_id(), 'goods_receipt_' || v_year)::text;
  -- lpad cuts a longer text, so the 10,000th receipt of a year must not go through a fixed length of 4.
  RETURN 'GR-' || v_year || '-' || lpad(v_next, greatest(4, length(v_next)), '0');
END;
$function$;
REVOKE ALL ON FUNCTION public.next_goods_receipt_number() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_goods_receipt_number() TO service_role, store_api;

ALTER TABLE public.goods_receipts ALTER COLUMN receipt_number SET DEFAULT public.next_goods_receipt_number();
