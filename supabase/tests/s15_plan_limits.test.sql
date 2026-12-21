-- S15 (#325): products and staff seats are checked against store_plan_limits in the database.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into public.stores (id, slug, status) values
  ('00000000-0000-4000-8000-0000000015d1', 'pgtap-s15-limits', 'active');

-- 1. No row: no limit.
select lives_ok(
  $$insert into public.products (id, store_id, slug, price)
    values ('00000000-0000-4000-8000-0000000015e1', '00000000-0000-4000-8000-0000000015d1', 's15l-p1', 10)$$,
  'a store with no limits row has no product limit');

-- 2-3. At the limit the next product is refused; a NULL limit is no limit.
insert into public.store_plan_limits (store_id, products, staff) values ('00000000-0000-4000-8000-0000000015d1', 1, 1);
select throws_ok(
  $$insert into public.products (id, store_id, slug, price)
    values ('00000000-0000-4000-8000-0000000015e2', '00000000-0000-4000-8000-0000000015d1', 's15l-p2', 10)$$,
  'ST152', 'plan_limit_reached', 'a product over the plan limit is refused');
update public.store_plan_limits set products = null where store_id = '00000000-0000-4000-8000-0000000015d1';
select lives_ok(
  $$insert into public.products (id, store_id, slug, price)
    values ('00000000-0000-4000-8000-0000000015e2', '00000000-0000-4000-8000-0000000015d1', 's15l-p2', 10)$$,
  'a NULL product limit is no limit');

-- Staff: users of the test store start as customers (store from app metadata).
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000015f1', 's15l-a@example.invalid', '{"store_id": "00000000-0000-4000-8000-0000000015d1"}'),
  ('00000000-0000-4000-8000-0000000015f2', 's15l-b@example.invalid', '{"store_id": "00000000-0000-4000-8000-0000000015d1"}'),
  ('00000000-0000-4000-8000-0000000015f3', 's15l-c@example.invalid', '{"store_id": "00000000-0000-4000-8000-0000000015d1"}');

-- 4-5. One seat: the first seller fits, the second is refused.
select lives_ok(
  $$update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000015f1'$$,
  'the first seller takes the one seat');
select throws_ok(
  $$update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-0000000015f2'$$,
  'ST152', 'plan_limit_reached', 'a second staff member over the seat limit is refused');

-- 6. Seller to courier keeps the seat.
select lives_ok(
  $$update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-0000000015f1'$$,
  'moving between seller and courier is not a new seat');

-- 7. The owner takes no seat.
select lives_ok(
  $$update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000015f3'$$,
  'the owner takes no staff seat');

-- 8. A freed seat can be taken again.
update public.users set role = 'customer', store_role_id = null where id = '00000000-0000-4000-8000-0000000015f1';
select lives_ok(
  $$update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000015f2'$$,
  'a freed seat can be taken');

-- 9. Clients cannot read or write the limits.
select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'store_plan_limits' and grantee in ('anon', 'authenticated')),
  0, 'anon and authenticated have no grants on store_plan_limits');

select * from finish();
rollback;
