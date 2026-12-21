-- rebuild_on_hand() is the only way past the on_hand guard: it resets the cached quantity to the
-- ledger sum. A direct update stays refused: by the guard (55000) for the table owner and service_role, and since
-- #540 F4 (rbac-v1 §9.4, S34) by the missing UPDATE grant (42501) for every browser session. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000b3', 'staff-repair@example.invalid'),
  ('00000000-0000-4000-8000-0000000000b5', 'admin-repair@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000000b3';
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000000b5';
set local session_replication_role = origin;

insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-0000000000b1', 'pgtap-on-hand', 1);
insert into public.product_variants (id, product_id, price, is_default)
values ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000b1', 1, false);
-- #321: stock comes in only on a variant with a cost, so the fixture gives its variants an opening cost.
select public.set_opening_cost(v, 1) from unnest(array['00000000-0000-4000-8000-0000000000b2']::uuid[]) v;
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000000000b2', 5, 'manual_adjustment');

-- Checked before the repair: rebuild_on_hand leaves its setting on until the transaction ends.
select throws_ok(
  $$update public.product_variants set on_hand = 9 where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '55000', null, 'a direct on_hand update is refused');

set local role service_role;
select throws_ok(
  $$update public.product_variants set on_hand = 9 where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '55000', null, 'direct on_hand update is refused for service_role');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b5","role":"authenticated"}';
select throws_ok(
  $$update public.product_variants set on_hand = 9 where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '42501', null, 'direct on_hand update is refused for admin (no browser UPDATE grant)');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b3","role":"authenticated"}';
select throws_ok(
  $$update public.product_variants set on_hand = 9 where id = '00000000-0000-4000-8000-0000000000b2'$$,
  '42501', null, 'direct on_hand update is refused for staff (no browser UPDATE grant)');
reset role;
reset request.jwt.claims;

select ok(not has_function_privilege('anon', 'public.rebuild_on_hand(uuid)', 'EXECUTE'),
  'anon cannot execute rebuild_on_hand(uuid)');
select ok(not has_function_privilege('authenticated', 'public.rebuild_on_hand(uuid)', 'EXECUTE'),
  'authenticated cannot execute rebuild_on_hand(uuid)');

-- Make the cached quantity disagree with the ledger, skipping the triggers.
set local session_replication_role = replica;
update public.product_variants set on_hand = 7 where id = '00000000-0000-4000-8000-0000000000b2';
set local session_replication_role = origin;

select lives_ok(
  $$select * from public.rebuild_on_hand('00000000-0000-4000-8000-0000000000b2')$$,
  'rebuild_on_hand can repair a wrong on_hand');
select is(
  (select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000000b2'),
  5::numeric, 'on_hand equals the ledger sum after the repair');
select is(
  (select count(*) from public.stock_movements where variant_id = '00000000-0000-4000-8000-0000000000b2'),
  1::bigint, 'the repair writes no movement');

-- Earlier in this file, rebuild_on_hand() repairs a real mismatch, which turns the setting
-- on for the rest of the transaction. This tests the same rule through the only supported path;
-- it must stay last.
select throws_ok(
  $$insert into public.product_variants (id, product_id, price, on_hand, is_default)
    values ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000b1', 1, 100, false)$$,
  '55000', null, 'the repair does not let a variant be inserted with stock');

select * from finish();
rollback;
