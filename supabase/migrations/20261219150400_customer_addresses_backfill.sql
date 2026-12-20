-- #501 (spec FR-20, 7.1): the single profile address (users.default_address) becomes the first entry of the address
-- book, as the default, unless the user already has a saved address. users.default_address stays as it is (no
-- screen reads it any more; dropped in a later clean-up).
-- Store with such users: one default address each, no label and no city (the old field had none), created now,
-- because the old field kept no date. Store without: no rows. Empty database: no rows.
INSERT INTO public.customer_addresses (store_id, user_id, address_line, is_default)
SELECT u.store_id, u.id, left(btrim(u.default_address), 500), true
FROM public.users AS u
WHERE u.default_address IS NOT NULL AND btrim(u.default_address) <> ''
  AND NOT EXISTS (SELECT 1 FROM public.customer_addresses AS a WHERE a.store_id = u.store_id AND a.user_id = u.id);
