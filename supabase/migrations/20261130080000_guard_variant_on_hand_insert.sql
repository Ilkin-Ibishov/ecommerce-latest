-- Refuse stock on variant insert. product_variants_guard_on_hand only fires on UPDATE, and staff may
-- insert variants, so a variant could be inserted with on_hand > 0 and no stock_movements row.
-- A new variant now starts at 0 for every role, service_role included, with no bypass; stock is
-- added through stock_movements. Existing rows, the UPDATE guard, policies and grants are not touched.
CREATE FUNCTION public.trg_guard_variant_on_hand_insert() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.on_hand <> 0 THEN
    RAISE EXCEPTION 'A new variant starts at 0 on_hand; stock is added through stock_movements.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.trg_guard_variant_on_hand_insert() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER product_variants_guard_on_hand_insert
  BEFORE INSERT ON public.product_variants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_variant_on_hand_insert();
