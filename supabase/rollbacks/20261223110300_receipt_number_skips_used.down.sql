-- Back to a counter that does not look at the numbers in use.
CREATE OR REPLACE FUNCTION public.next_goods_receipt_number()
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
