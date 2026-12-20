-- #502 (spec 7.2, BR-18): a saved address keeps its pin, both or neither, inside Azerbaijan's box like the order's.
-- Columns only: existing saved addresses keep NULL.
ALTER TABLE public.customer_addresses
  ADD COLUMN lat numeric(9,6),
  ADD COLUMN lng numeric(9,6),
  ADD CONSTRAINT chk_customer_addresses_location_pair CHECK ((lat IS NULL) = (lng IS NULL)),
  ADD CONSTRAINT chk_customer_addresses_lat_az CHECK (lat BETWEEN 38.3 AND 41.95),
  ADD CONSTRAINT chk_customer_addresses_lng_az CHECK (lng BETWEEN 44.7 AND 50.9);
