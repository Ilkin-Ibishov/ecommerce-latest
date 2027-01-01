-- Rollback of 20261231120000_order_item_wrap_hidden_online.sql: back to the definition in 20261227221000_variant_lifecycle.sql,
-- where a hidden product is refused in every online order (ST216), the shop's packaging product too.
CREATE OR REPLACE FUNCTION public.trg_order_item_product_on_sale()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_status text;
  v_variant_archived_at timestamptz;
BEGIN
  IF NEW.variant_id IS NOT NULL THEN
    SELECT v.archived_at INTO v_variant_archived_at
    FROM public.product_variants AS v
    WHERE v.id = NEW.variant_id;
    IF v_variant_archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'Variant % is archived and not for sale', NEW.variant_id USING ERRCODE = 'ST222';
    END IF;
  END IF;

  SELECT p.status INTO v_status
  FROM public.products AS p
  WHERE p.id = COALESCE((SELECT v.product_id FROM public.product_variants AS v WHERE v.id = NEW.variant_id),
                        NEW.product_id);
  IF v_status IS NULL OR v_status = 'active' THEN
    RETURN NEW;
  END IF;
  IF v_status = 'archived' THEN
    RAISE EXCEPTION 'Product % is archived and not for sale', NEW.product_id USING ERRCODE = 'ST215';
  END IF;
  IF (SELECT o.source FROM public.orders AS o WHERE o.id = NEW.order_id) = 'online' THEN
    RAISE EXCEPTION 'Product % is hidden and not sold online', NEW.product_id USING ERRCODE = 'ST216';
  END IF;
  RETURN NEW;
END;
$function$;
