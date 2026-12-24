-- #658: where a product may still be sold, checked on the line itself so no route can go round it.
--   * order_items (BEFORE INSERT): an archived product is refused in any order (ST215); a hidden product is refused
--     in an online order (ST216), because only active products are on the shop window. Phone and WhatsApp orders
--     that staff enter may take a hidden product, as the till does (rule Q11).
--   * counter_sale_lines (BEFORE INSERT): an archived product is refused at the till (ST215, decision 1 on #658).
-- Only new lines are checked: an order or sale made before the change keeps its lines, and an edit that keeps a
-- line updates it (edit_order), so open orders go on as normal. Returns write customer_return_lines and still work.
-- Named zz_ to run after each table's store_api guard. No data changes: same on an empty database and with rows.
-- Rollback: supabase/rollbacks/20261224140400_products_status_sale_guards.down.sql
CREATE FUNCTION public.trg_order_item_product_on_sale() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
AS $function$
DECLARE
  v_status text;
BEGIN
  SELECT p.status INTO v_status
  FROM public.products p
  WHERE p.id = COALESCE((SELECT v.product_id FROM public.product_variants v WHERE v.id = NEW.variant_id),
                        NEW.product_id);
  IF v_status IS NULL OR v_status = 'active' THEN
    RETURN NEW;
  END IF;
  IF v_status = 'archived' THEN
    RAISE EXCEPTION 'Product % is archived and not for sale', NEW.product_id USING ERRCODE = 'ST215';
  END IF;
  IF (SELECT o.source FROM public.orders o WHERE o.id = NEW.order_id) = 'online' THEN
    RAISE EXCEPTION 'Product % is hidden and not sold online', NEW.product_id USING ERRCODE = 'ST216';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_order_item_product_on_sale() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_order_items_zz_product_on_sale
  BEFORE INSERT ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_order_item_product_on_sale();

CREATE FUNCTION public.trg_counter_sale_line_product_on_sale() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.product_variants v
             JOIN public.products p ON p.store_id = v.store_id AND p.id = v.product_id
             WHERE v.id = NEW.variant_id AND p.status = 'archived') THEN
    RAISE EXCEPTION 'The product of variant % is archived and not for sale', NEW.variant_id USING ERRCODE = 'ST215';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_counter_sale_line_product_on_sale() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_counter_sale_lines_zz_product_on_sale
  BEFORE INSERT ON public.counter_sale_lines
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_counter_sale_line_product_on_sale();
