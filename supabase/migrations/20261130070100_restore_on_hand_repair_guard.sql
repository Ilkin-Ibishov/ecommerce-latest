-- Let rebuild_on_hand() past the on_hand guard again. The function below is copied from
-- 20261104110000 (only the schema name is added); the baseline has an older version that ignores
-- inventory.allow_on_hand_repair, so the repair always failed. Only rebuild_on_hand() sets it.
-- The trigger and grants are unchanged, and existing rows are not touched.
CREATE OR REPLACE FUNCTION public.trg_guard_variant_on_hand_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.on_hand IS DISTINCT FROM OLD.on_hand 
     AND pg_trigger_depth() <= 1 
     AND COALESCE(current_setting('inventory.allow_on_hand_repair', true), 'false') <> 'true' THEN
    RAISE EXCEPTION 'Direct update of product_variants.on_hand is forbidden. Changes must be recorded via stock_movements.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
