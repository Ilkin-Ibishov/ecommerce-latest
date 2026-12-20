-- #501 (spec 7.1, BR-17): the saved address an order came from. A plain reference, no foreign key: the order keeps
-- its own copy of the address and details, so editing or deleting the saved address never changes the order (E-18).
-- Column only: existing orders keep NULL.
ALTER TABLE public.orders ADD COLUMN customer_address_id uuid;
