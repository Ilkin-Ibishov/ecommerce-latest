-- S13 gift boxes (spec AC 12, rules §11): at the till a box line takes at most the box's on hand (ST136), so a short
-- box is refused instead of held for the owner, whatever the store's negative-stock setting; and a seller never
-- sells a box below its price (ST137): neither its unit price nor its line total (after a cart discount) may be
-- under the list price. The owner may cut a box. A held deposit fulfilled at the till sells at the price agreed when
-- it was taken, so it is not checked again. New trigger only: the same on an empty database and on one with rows.
CREATE FUNCTION public.trg_counter_box_line_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_on_hand numeric;
  v_sold numeric;
  v_role text;
  v_hash text;
BEGIN
  SELECT pv.on_hand INTO v_on_hand
  FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = NEW.variant_id AND p.kind = 'bundle';
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT COALESCE(sum(l.quantity), 0) INTO v_sold
  FROM public.counter_sale_lines l WHERE l.sale_id = NEW.sale_id AND l.variant_id = NEW.variant_id;
  IF v_sold > v_on_hand THEN
    RAISE EXCEPTION 'Only % prepared boxes in stock', GREATEST(v_on_hand, 0) USING ERRCODE = 'ST136';
  END IF;
  SELECT u.role, cs.payload_hash INTO v_role, v_hash
  FROM public.counter_sales cs JOIN public.users u ON u.id = cs.posted_by
  WHERE cs.id = NEW.sale_id;
  IF v_role IS DISTINCT FROM 'admin' AND v_hash NOT LIKE 'reservation:%'
     AND (NEW.charged_unit_price < NEW.list_unit_price OR NEW.net_line_total < NEW.list_unit_price * NEW.quantity) THEN
    RAISE EXCEPTION 'A seller cannot sell a gift box below its price' USING ERRCODE = 'ST137';
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.trg_counter_box_line_check() FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.trg_counter_box_line_check() TO service_role;

CREATE TRIGGER trg_counter_sale_lines_box_check AFTER INSERT ON public.counter_sale_lines
  FOR EACH ROW EXECUTE FUNCTION public.trg_counter_box_line_check();
