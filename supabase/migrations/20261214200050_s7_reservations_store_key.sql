-- S7 till close (design note §2): reservation_payments and cash_movements point at a hold with a composite key
-- (store_id, reservation_id), as every tenant table does (t1_tenant_schema test 3). reservations gets the matching
-- unique key. The id is already unique, so the key holds on any existing rows: the same on an empty database and on
-- one with rows.
ALTER TABLE public.reservations ADD CONSTRAINT reservations_store_id_id_key UNIQUE (store_id, id);
