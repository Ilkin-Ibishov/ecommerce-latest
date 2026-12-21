-- #500 (docs/design-notes/delivery-v2-phase-2.md §3.1): building, entrance, floor, apartment and landmark on the order,
-- so the courier no longer phones for them (gap G-12). Free text, each 1 to 100 characters or NULL; only the text address
-- stays required. Columns only: existing orders keep NULL and show as before. Applies to an empty database and to one
-- with orders.
ALTER TABLE public.orders
  ADD COLUMN building text,
  ADD COLUMN entrance text,
  ADD COLUMN floor text,
  ADD COLUMN apartment text,
  ADD COLUMN landmark text,
  ADD CONSTRAINT chk_orders_building_len CHECK (char_length(building) BETWEEN 1 AND 100),
  ADD CONSTRAINT chk_orders_entrance_len CHECK (char_length(entrance) BETWEEN 1 AND 100),
  ADD CONSTRAINT chk_orders_floor_len CHECK (char_length(floor) BETWEEN 1 AND 100),
  ADD CONSTRAINT chk_orders_apartment_len CHECK (char_length(apartment) BETWEEN 1 AND 100),
  ADD CONSTRAINT chk_orders_landmark_len CHECK (char_length(landmark) BETWEEN 1 AND 100);
