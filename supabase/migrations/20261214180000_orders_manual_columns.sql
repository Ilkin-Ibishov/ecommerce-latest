-- S9 (docs/archive/design-notes/s9-manual-orders.md §1): phone and WhatsApp orders typed in admin.
--   source           where the order came from: online checkout, a phone call or WhatsApp.
--   entered_by       the staff member who typed a manual order (null for online orders).
--   confirmed_total  the total the customer last agreed to, kept while an edit has the order's total above it: the
--                    customer confirms the new total by phone before a courier is assigned (rules §4). Set by an edit
--                    that raises a phone_verified order's total; cleared by an answered call or an edit back down.
-- user_id becomes nullable: a manual order is linked to the store's customer account with that phone, or to none.
-- Applies to an empty database and to one with rows: existing orders become source 'online' with the other two null,
-- and every existing row has a user_id, so the new check holds.
ALTER TABLE public.orders
  ADD COLUMN source text NOT NULL DEFAULT 'online',
  ADD COLUMN entered_by uuid,
  ADD COLUMN confirmed_total numeric(10,2);

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_source CHECK (source IN ('online', 'phone', 'whatsapp')),
  ADD CONSTRAINT chk_orders_entered_by_manual CHECK ((source = 'online') = (entered_by IS NULL)),
  ADD CONSTRAINT chk_orders_confirmed_total CHECK (confirmed_total IS NULL OR confirmed_total >= 0),
  ADD CONSTRAINT orders_entered_by_fkey FOREIGN KEY (store_id, entered_by)
    REFERENCES public.users(store_id, id) ON DELETE RESTRICT;

ALTER TABLE public.orders ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_user_or_manual CHECK (user_id IS NOT NULL OR source <> 'online');

CREATE INDEX idx_orders_entered_by ON public.orders (store_id, entered_by) WHERE entered_by IS NOT NULL;
