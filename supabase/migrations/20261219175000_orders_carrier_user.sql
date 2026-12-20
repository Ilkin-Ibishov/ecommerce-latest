-- #494 (docs/design-notes/delivery-v2-phase-1.md §2, spec §7.1): who carries an own-courier order. A courier, a seller
-- or the owner (FR-02). courier_id stays as it is for everything that reads it (the courier's screen, cash hand-overs,
-- debts) and is set only when the carrier is a courier; trg_orders_carrier_sync keeps a courier written to courier_id
-- as the carrier too.
-- Backfill: an order with a courier gets that courier as its carrier. Others stay null. The orders updated_at trigger is
-- held off for the backfill. An empty database has no rows.
ALTER TABLE public.orders ADD COLUMN carrier_user_id uuid;

ALTER TABLE public.orders DISABLE TRIGGER trg_orders_updated_at;
UPDATE public.orders AS o SET carrier_user_id = o.courier_id WHERE o.courier_id IS NOT NULL;
ALTER TABLE public.orders ENABLE TRIGGER trg_orders_updated_at;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_carrier_user_id_fkey FOREIGN KEY (store_id, carrier_user_id)
  REFERENCES public.users(store_id, id) ON DELETE RESTRICT;

CREATE INDEX idx_orders_carrier_user ON public.orders USING btree (store_id, carrier_user_id)
  WHERE (carrier_user_id IS NOT NULL);
