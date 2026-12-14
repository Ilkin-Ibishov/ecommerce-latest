-- S13 gift boxes (rules §11): a box at 0 is out of stock; no movement takes a box below 0, even in a store that
-- allows negative stock (ST001, as for any store that does not). Started from the latest trg_apply_stock_movement
-- (supabase/schema.snapshot.txt); only the box check is new. Replaces a function only: the same on an empty
-- database and on one with rows.
CREATE OR REPLACE FUNCTION public.trg_apply_stock_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_new_stock numeric(12,3);
  v_allow_negative boolean := false;
  v_track_stock boolean;
BEGIN
  SELECT track_stock INTO v_track_stock
  FROM public.product_variants
  WHERE id = NEW.variant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
  END IF;
  IF NOT v_track_stock THEN
    RAISE EXCEPTION 'Stock movements cannot be created for non-tracked variant %', NEW.variant_id
      USING ERRCODE = 'ST030';
  END IF;
  v_allow_negative := COALESCE((SELECT ss.allow_negative_stock FROM public.site_settings ss WHERE ss.store_id = NEW.store_id), false);
  IF v_allow_negative THEN
    UPDATE public.product_variants
    SET on_hand = on_hand + NEW.quantity_delta,
        updated_at = now()
    WHERE id = NEW.variant_id
    RETURNING on_hand INTO v_new_stock;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
    END IF;
    IF v_new_stock < 0 AND EXISTS (
      SELECT 1 FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
      WHERE pv.id = NEW.variant_id AND p.kind = 'bundle'
    ) THEN
      -- S13: a gift box is sold only from prepared boxes, whatever the store's negative-stock setting.
      RAISE EXCEPTION 'Insufficient stock for variant %', NEW.variant_id USING ERRCODE = 'ST001';
    END IF;
    IF v_new_stock < 0 THEN
      NEW.negative_stock_override := true;
    END IF;
  ELSE
    UPDATE public.product_variants
    SET on_hand = on_hand + NEW.quantity_delta,
        updated_at = now()
    WHERE id = NEW.variant_id AND (on_hand + NEW.quantity_delta) >= 0
    RETURNING on_hand INTO v_new_stock;
    IF NOT FOUND THEN
      IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = NEW.variant_id) THEN
        RAISE EXCEPTION 'Variant not found: %', NEW.variant_id USING ERRCODE = 'ST002';
      ELSE
        RAISE EXCEPTION 'Insufficient stock for variant %', NEW.variant_id USING ERRCODE = 'ST001';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
