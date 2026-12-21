-- #492 (docs/design-notes/delivery-v2-phase-1.md §3.1, §3.5 step 1): who carries a delivery method's orders.
--   kind: own_courier (the store's courier, or later the owner or a seller), external (Bolt, Wolt, a taxi), post, or
--     pickup (collected at the shop). Text with a CHECK, as users.role.
--   is_pickup stays for this phase because many readers use it; chk_delivery_methods_kind_pickup keeps the two in step.
-- Backfill: a pickup method becomes pickup, every other method own_courier, which is what they mean today. The
-- updated_at trigger is held off for the backfill so the methods do not look edited. An empty database has no rows;
-- a store with no methods is untouched. Nothing reads kind yet, so behaviour does not change.
ALTER TABLE public.delivery_methods ADD COLUMN kind text;

ALTER TABLE public.delivery_methods DISABLE TRIGGER trg_delivery_methods_updated_at;
UPDATE public.delivery_methods AS m
SET kind = CASE WHEN m.is_pickup THEN 'pickup' ELSE 'own_courier' END;
ALTER TABLE public.delivery_methods ENABLE TRIGGER trg_delivery_methods_updated_at;

ALTER TABLE public.delivery_methods
  ALTER COLUMN kind SET DEFAULT 'own_courier',
  ALTER COLUMN kind SET NOT NULL,
  ADD CONSTRAINT chk_delivery_methods_kind CHECK (kind = ANY (ARRAY['own_courier', 'external', 'post', 'pickup'])),
  ADD CONSTRAINT chk_delivery_methods_kind_pickup CHECK (is_pickup = (kind = 'pickup'));
