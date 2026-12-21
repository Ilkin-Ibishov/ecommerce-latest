-- CAT-008: Staff cannot insert or update product_variants directly via PostgREST/RLS.
-- Since #540 F4 (rbac-v1 §9.4, S34) no browser role writes product_variants: anon and authenticated hold no INSERT,
-- UPDATE or DELETE, so staff, customers and the owner's own browser session are all refused (42501), and the
-- staff price trigger is gone (§9.3). service_role (the API) keeps write access; everyone can still read.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin-var@example.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'staff-var@example.invalid'),
  ('00000000-0000-4000-8000-0000000000a3', 'cust-var@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000000a1';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000000a2';
set local session_replication_role = origin;

insert into public.products (id, slug, price) values
  ('00000000-0000-4000-8000-0000000000b1', 'pgtap-var-rls', 25.00);
insert into public.product_variants (id, product_id, sku, price, is_default) values
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000b1', 'VAR-RLS-1', 25.00, true);

-- Staff JWT: can read, cannot insert, update (price/is_default/sku), or delete.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';

select is(
  (select count(*) from public.product_variants where id = '00000000-0000-4000-8000-0000000000b2'),
  1::bigint,
  'staff can select product_variants');

select throws_ok(
  $$insert into public.product_variants (product_id, sku, price)
    values ('00000000-0000-4000-8000-0000000000b1', 'STAFF-FORGED', 0.01)$$,
  '42501', null,
  'staff cannot insert a variant via PostgREST RLS');

select throws_ok(
  $$update public.product_variants set price = 0.01
    where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '42501', null,
  'staff update of price is refused');

select is(
  (select price from public.product_variants where id = '00000000-0000-4000-8000-0000000000b2'),
  25.00::numeric(10,2),
  'variant price remains unchanged after staff update attempt');

select throws_ok(
  $$update public.product_variants set is_default = false
    where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '42501', null,
  'staff update of is_default is refused');

select is(
  (select is_default from public.product_variants where id = '00000000-0000-4000-8000-0000000000b2'),
  true,
  'variant is_default remains unchanged after staff update attempt');

select throws_ok(
  $$update public.product_variants set sku = 'HIJACKED'
    where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '42501', null,
  'staff update of sku is refused');

select throws_ok(
  $$delete from public.product_variants
    where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '42501', null,
  'staff delete is refused');

-- Customer JWT: denied insert and update.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a3","role":"authenticated"}';

select throws_ok(
  $$insert into public.product_variants (product_id, sku, price)
    values ('00000000-0000-4000-8000-0000000000b1', 'CUST-FORGED', 0.01)$$,
  '42501', null,
  'customer cannot insert a variant');

-- Admin (owner) JWT: since F4 the owner's browser session cannot write variants either; the API does.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

select throws_ok(
  $$insert into public.product_variants (id, product_id, sku, price, is_default)
    values ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000b1', 'VAR-RLS-2', 40.00, false)$$,
  '42501', null,
  'admin browser session cannot insert a variant');

select throws_ok(
  $$update public.product_variants set price = 45.00
    where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '42501', null,
  'admin browser session cannot update a variant price');

select throws_ok(
  $$update public.product_variants set is_default = false
    where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '42501', null,
  'admin browser session cannot unset is_default');

select is(
  (select price from public.product_variants where id = '00000000-0000-4000-8000-0000000000b2'),
  25.00::numeric(10,2),
  'admin still reads the variant, price unchanged');

-- service_role (Express API): can insert and update variants.
reset role;
reset request.jwt.claims;
set local role service_role;

select lives_ok(
  $$insert into public.product_variants (id, product_id, sku, price, is_default)
    values ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000b1', 'VAR-RLS-3', 15.00, false)$$,
  'service_role can insert a variant');

select lives_ok(
  $$update public.product_variants set sku = 'VAR-RLS-3-EDITED', price = 18.00
    where id = '00000000-0000-4000-8000-0000000000b4'$$,
  'service_role can update a variant');

select * from finish();
rollback;
