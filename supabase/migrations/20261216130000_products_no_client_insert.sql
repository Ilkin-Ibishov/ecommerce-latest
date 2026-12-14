-- #331: a product is created only through the API (admin_save_product, admin_duplicate_product, save_gift_box and
-- the import, all as the service role), so the plan's product limit is always checked first. The baseline still
-- gave anon and authenticated INSERT on products, and the "Products: admin write" policy let a store owner insert
-- rows straight through the database API with their own sign-in, past that check. Taking the grant away closes the
-- path; reads, and the owner's other writes, are unchanged. Grants only: the same on an empty database and on one
-- with rows.
REVOKE INSERT ON TABLE public.products FROM anon, authenticated;
