-- #495 (spec §7.1, FR-03, BR-14): what a service or the post took and what the shop paid it.
--   carrier_name: the service (Bolt, Wolt, a taxi) or post office, 1 to 60 characters.
--   tracking_ref: its tracking reference, up to 100 characters (required for post on shipped, DL025).
--   carrier_cost_azn: what the shop paid the service; the shop's cost, apart from the delivery fee the customer pays.
-- No backfill: no order was handed to a service before this. Empty database and existing rows: columns are null.
ALTER TABLE public.orders
  ADD COLUMN carrier_name text,
  ADD COLUMN tracking_ref text,
  ADD COLUMN carrier_cost_azn numeric(10,2);

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_carrier_name CHECK (carrier_name IS NULL OR char_length(btrim(carrier_name)) BETWEEN 1 AND 60),
  ADD CONSTRAINT chk_orders_tracking_ref CHECK (tracking_ref IS NULL OR char_length(btrim(tracking_ref)) BETWEEN 1 AND 100),
  ADD CONSTRAINT chk_orders_carrier_cost CHECK (carrier_cost_azn IS NULL OR carrier_cost_azn >= 0);
