-- #501 (docs/design-notes/delivery-v2-phase-2.md §2, spec 7.2, FR-20, BR-17, BR-18, BR-21): the customer's address book.
-- One row per saved address: an optional label (Home, Work), the city from the fixed list, the text address, the
-- #500 details and whether it is a gift recipient's address (never the default). At most one default per account (partial unique index); the 10-address limit and the default rules
-- live in the functions of 20261219150200. Coordinates come with #502.
-- Isolation: store_isolation and store_api_scope as every tenant table (add_store_isolation), the store_id guards,
-- and customers may read only their own rows; every write goes through the API's definer functions.
-- Applies to an empty database and to one with data: the table starts empty (the backfill is 20261219150400).
CREATE TABLE public.customer_addresses (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  store_id uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  user_id uuid NOT NULL,
  label text,
  city text,
  address_line text NOT NULL,
  building text,
  entrance text,
  floor text,
  apartment text,
  landmark text,
  is_default boolean NOT NULL DEFAULT false,
  is_gift boolean NOT NULL DEFAULT false,
  last_used_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_addresses_user_id_fkey FOREIGN KEY (store_id, user_id)
    REFERENCES public.users(store_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_customer_addresses_gift_not_default CHECK (NOT (is_gift AND is_default)),
  CONSTRAINT chk_customer_addresses_label_len CHECK (char_length(label) BETWEEN 1 AND 40),
  CONSTRAINT chk_customer_addresses_city CHECK (city IS NULL OR public.is_delivery_city(city)),
  CONSTRAINT chk_customer_addresses_line_len CHECK (char_length(address_line) BETWEEN 1 AND 500),
  CONSTRAINT chk_customer_addresses_building_len CHECK (char_length(building) BETWEEN 1 AND 100),
  CONSTRAINT chk_customer_addresses_entrance_len CHECK (char_length(entrance) BETWEEN 1 AND 100),
  CONSTRAINT chk_customer_addresses_floor_len CHECK (char_length(floor) BETWEEN 1 AND 100),
  CONSTRAINT chk_customer_addresses_apartment_len CHECK (char_length(apartment) BETWEEN 1 AND 100),
  CONSTRAINT chk_customer_addresses_landmark_len CHECK (char_length(landmark) BETWEEN 1 AND 100)
);

CREATE INDEX customer_addresses_user_idx ON public.customer_addresses (store_id, user_id);
CREATE UNIQUE INDEX customer_addresses_one_default ON public.customer_addresses (store_id, user_id) WHERE is_default;

ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;
SELECT public.add_store_isolation('public.customer_addresses');
-- The helper grants store_api every write; this table is written only by the definer functions, which keep the limit.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.customer_addresses FROM store_api;

CREATE POLICY "CustomerAddresses: own read" ON public.customer_addresses
  FOR SELECT TO authenticated USING (user_id = auth.uid());
GRANT SELECT ON TABLE public.customer_addresses TO authenticated;

CREATE TRIGGER trg_customer_addresses_guard_store_id BEFORE UPDATE ON public.customer_addresses
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_customer_addresses_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.customer_addresses
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
