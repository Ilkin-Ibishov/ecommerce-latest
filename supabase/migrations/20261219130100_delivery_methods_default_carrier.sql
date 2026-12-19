-- #492 (docs/design-notes/delivery-v2-phase-1.md §3.1): the service a store usually hands an external or post method's
-- orders to ("Wolt", "Azərpoçt"). #495 prefills the order's carrier name from it. Only external and post methods
-- may have one. New nullable column with no backfill: applies the same way to an empty database and to one with rows.
ALTER TABLE public.delivery_methods
  ADD COLUMN default_carrier_name text,
  ADD CONSTRAINT chk_delivery_methods_default_carrier CHECK (
    default_carrier_name IS NULL
    OR (char_length(btrim(default_carrier_name)) BETWEEN 1 AND 60 AND kind = ANY (ARRAY['external', 'post'])));
