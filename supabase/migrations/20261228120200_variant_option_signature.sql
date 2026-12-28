-- #785: two saves at once must not create two variants of one product with the same option combination; the app
-- check (checkVariantOptionRules) reads before it writes, so only the database can stop the race.
-- option_signature = the variant's option value ids, sorted and joined with ',' (null when it has none), kept by a
-- trigger on variant_option_values. The exclusion is deferred: admin_update_variant inserts the new values before it
-- deletes the old ones, and values arrive row by row, so only the committed state counts. Archived variants count.
-- product_id is the products primary key, so store_id is not part of the key.
-- Applies to an empty database and to one with rows (backfill below); an existing duplicate combination fails it.

ALTER TABLE public.product_variants ADD COLUMN option_signature text;

CREATE FUNCTION public.trg_sync_variant_option_signature()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
BEGIN
  FOR v_id IN
    SELECT DISTINCT x.id
    FROM unnest(ARRAY[
      CASE WHEN TG_OP <> 'INSERT' THEN OLD.variant_id END,
      CASE WHEN TG_OP <> 'DELETE' THEN NEW.variant_id END
    ]) AS x(id)
    WHERE x.id IS NOT NULL
    ORDER BY x.id
  LOOP
    -- Lock first, so the UPDATE below reads values committed by a concurrent writer of the same variant.
    -- NO KEY UPDATE does not conflict with the foreign-key lock that writer already holds.
    -- A variant that is being deleted (cascade) matches no row in either statement.
    PERFORM 1 FROM public.product_variants AS pv WHERE pv.id = v_id FOR NO KEY UPDATE;

    UPDATE public.product_variants AS pv
    SET option_signature = (
      SELECT string_agg(vov.option_value_id::text, ',' ORDER BY vov.option_value_id)
      FROM public.variant_option_values AS vov
      WHERE vov.variant_id = v_id
    )
    WHERE pv.id = v_id;
  END LOOP;

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_sync_variant_option_signature() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_variant_option_values_sync_signature
  AFTER INSERT OR UPDATE OR DELETE ON public.variant_option_values
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_variant_option_signature();

UPDATE public.product_variants AS pv
SET option_signature = s.signature
FROM (
  SELECT vov.variant_id, string_agg(vov.option_value_id::text, ',' ORDER BY vov.option_value_id) AS signature
  FROM public.variant_option_values AS vov
  GROUP BY vov.variant_id
) AS s
WHERE pv.id = s.variant_id;

ALTER TABLE public.product_variants
  ADD CONSTRAINT product_variants_option_signature_excl
  EXCLUDE USING btree (product_id WITH =, option_signature WITH =)
  WHERE (option_signature IS NOT NULL)
  DEFERRABLE INITIALLY DEFERRED;
