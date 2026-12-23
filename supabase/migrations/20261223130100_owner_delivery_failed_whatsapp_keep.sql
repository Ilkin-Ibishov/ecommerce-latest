-- #615 Part D (owner 2026-12-23): the owner's WhatsApp message for a failed delivery attempt is now sent only when
-- the store setting delivery_failed_owner_whatsapp reads "true"; a missing row means off.
-- Until now a missing row meant on. A store with orders may have been getting the message without touching the
-- switch, so it keeps it: it gets an explicit "true". Existing rows ("true" or "false") are left as they are.
-- A store with no orders yet never got the message, so it starts with the new default (off), like a new store.
-- A database with no orders, such as a fresh one, inserts nothing.
INSERT INTO public.store_settings (store_id, key, value)
SELECT s.id, 'delivery_failed_owner_whatsapp', 'true'
FROM public.stores AS s
WHERE EXISTS (SELECT 1 FROM public.orders AS o WHERE o.store_id = s.id)
ON CONFLICT (store_id, key) DO NOTHING;
