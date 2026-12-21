-- #502 (docs/design-notes/delivery-v2-phase-2.md §2.3, spec 7.1, 9.3, FR-17, E-15): the delivery pin on the order.
-- delivery_lat / delivery_lng: the point the customer confirmed on the map, both or neither, inside Azerbaijan's box
-- (lat 38.3 to 41.95, lng 44.7 to 50.9), so a pin abroad or far at sea is refused (23514).
-- address_source: where the address came from: text (typed, no pin), autocomplete (a Google suggestion) or pin (moved
-- or placed on the map). A pin needs autocomplete or pin. place_id: the Google place id of a picked suggestion.
-- Columns only: existing orders keep NULL and show as before. Applies to an empty database and to one with orders.
ALTER TABLE public.orders
  ADD COLUMN delivery_lat numeric(9,6),
  ADD COLUMN delivery_lng numeric(9,6),
  ADD COLUMN address_source text,
  ADD COLUMN place_id text,
  ADD CONSTRAINT chk_orders_location_pair CHECK ((delivery_lat IS NULL) = (delivery_lng IS NULL)),
  ADD CONSTRAINT chk_orders_lat_az CHECK (delivery_lat BETWEEN 38.3 AND 41.95),
  ADD CONSTRAINT chk_orders_lng_az CHECK (delivery_lng BETWEEN 44.7 AND 50.9),
  ADD CONSTRAINT chk_orders_address_source CHECK (address_source IN ('text', 'autocomplete', 'pin')),
  ADD CONSTRAINT chk_orders_location_source CHECK (delivery_lat IS NULL OR address_source IN ('autocomplete', 'pin')),
  ADD CONSTRAINT chk_orders_place_id_len CHECK (char_length(place_id) BETWEEN 1 AND 300);
