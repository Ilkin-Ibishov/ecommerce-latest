-- #913 (gift flow part 2): the packaging of a gift order is one product the owner picks in Settings › Hədiyyə
-- (store_settings key recipient_wrap_product_id); its variants are the choices. The owner keeps that product hidden so
-- it is not on the shop window, and the API adds the chosen variant as an ordinary line of a gift order (only the API
-- keeps it to gift orders: the gift row is written after the lines). So a hidden product is now refused in an online
-- order (ST216) unless it is that shop's packaging product; everything else in
-- trg_order_item_product_on_sale stays as in 20261227221000_variant_lifecycle.sql (archived variant ST222, archived
-- product ST215, phone orders take hidden products). Only new lines are checked, as before. No data changes: same on
-- an empty database and with rows. Rollback: supabase/rollbacks/20261231120000_order_item_wrap_hidden_online.down.sql
CREATE OR REPLACE FUNCTION public.trg_order_item_product_on_sale()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_status text;
  v_product uuid;
  v_variant_archived_at timestamptz;
  v_source text;
  v_store uuid;
BEGIN
  IF NEW.variant_id IS NOT NULL THEN
    SELECT v.archived_at INTO v_variant_archived_at
    FROM public.product_variants AS v
    WHERE v.id = NEW.variant_id;
    IF v_variant_archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'Variant % is archived and not for sale', NEW.variant_id USING ERRCODE = 'ST222';
    END IF;
  END IF;

  v_product := COALESCE((SELECT v.product_id FROM public.product_variants AS v WHERE v.id = NEW.variant_id),
                        NEW.product_id);
  SELECT p.status INTO v_status FROM public.products AS p WHERE p.id = v_product;
  IF v_status IS NULL OR v_status = 'active' THEN
    RETURN NEW;
  END IF;
  IF v_status = 'archived' THEN
    RAISE EXCEPTION 'Product % is archived and not for sale', NEW.product_id USING ERRCODE = 'ST215';
  END IF;
  SELECT o.source, o.store_id INTO v_source, v_store FROM public.orders AS o WHERE o.id = NEW.order_id;
  IF v_source = 'online' AND NOT EXISTS (
    SELECT 1 FROM public.store_settings AS s
    WHERE s.store_id = v_store AND s.key = 'recipient_wrap_product_id' AND s.value = v_product::text
  ) THEN
    RAISE EXCEPTION 'Product % is hidden and not sold online', NEW.product_id USING ERRCODE = 'ST216';
  END IF;
  RETURN NEW;
END;
$function$;
