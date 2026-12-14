-- S6 till payments (docs/design-notes/s6-till-payments.md §1.1, rules §5): the till's four methods are cash, card,
-- kartdan karta and Borc (debt); "other" is dropped for new sales and kept inactive so old sales still reference it.
-- Every existing store gets the two new rows (new stores get them from DEFAULT_PAYMENT_METHODS at provisioning).
-- Applies the same way to an empty database (only the default store, if any) and to one with rows; reruns are not
-- possible (one migration, once per database) and ON CONFLICT keeps a store that already has a row.
INSERT INTO public.payment_methods (store_id, code, label, active)
SELECT s.id, m.code, m.label, true
FROM public.stores s
CROSS JOIN (VALUES ('card_to_card', 'Kartdan karta'), ('debt', 'Borc')) AS m(code, label)
ON CONFLICT (store_id, code) DO NOTHING;

UPDATE public.payment_methods SET active = false WHERE code = 'other';
