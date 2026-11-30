-- A new variant starts at 0: stock is added only through stock_movements, for every role, so no
-- variant can be inserted with stock and no ledger row. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000c0', 'admin@example.invalid'),
  ('00000000-0000-4000-8000-0000000000c1', 'staff@example.invalid'),
  ('00000000-0000-4000-8000-0000000000c2', 'customer@example.invalid');
-- Roles are normally changed through set_user_role(); the fixture skips its triggers.
set local session_replication_role = replica;
update public.users set role = 'admin' where id = '00000000-0000-4000-8000-0000000000c0';
update public.users set role = 'staff' where id = '00000000-0000-4000-8000-0000000000c1';
set local session_replication_role = origin;

insert into public.products (id, slug, price)
values ('00000000-0000-4000-8000-0000000000d1', 'pgtap-insert-guard', 1);
insert into public.product_variants (id, product_id, price, is_default)
values ('00000000-0000-4000-8000-0000000000e0', '00000000-0000-4000-8000-0000000000d1', 1, false);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}';

select lives_ok(
  $$insert into public.product_variants (id, product_id, price)
    values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 1)$$,
  'staff can insert a variant without on_hand');
select is(
  (select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000000e1'),
  0::numeric, 'it is stored as 0');
select lives_ok(
  $$insert into public.product_variants (id, product_id, price, on_hand)
    values ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d1', 1, 0)$$,
  'staff can insert a variant with on_hand = 0');
select throws_ok(
  $$insert into public.product_variants (id, product_id, price, on_hand)
    values ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000d1', 1, 100)$$,
  '55000', null, 'staff cannot insert a variant with on_hand = 100');
select throws_ok(
  $$insert into public.product_variants (id, product_id, price, on_hand)
    values ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000d1', 1, -1)$$,
  '55000', null, 'staff cannot insert a variant with a negative on_hand');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000c2","role":"authenticated"}';
select throws_ok(
  $$insert into public.product_variants (id, product_id, price, on_hand)
    values ('00000000-0000-4000-8000-0000000000e6', '00000000-0000-4000-8000-0000000000d1', 1, 0)$$,
  '42501', null, 'a customer is still refused by RLS');

reset role;
set local role service_role;
select throws_ok(
  $$insert into public.product_variants (id, product_id, price, on_hand)
    values ('00000000-0000-4000-8000-0000000000e7', '00000000-0000-4000-8000-0000000000d1', 1, 100)$$,
  '55000', null, 'service_role cannot insert a variant with on_hand = 100');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000c0","role":"authenticated"}';
select throws_ok(
  $$insert into public.product_variants (id, product_id, price, on_hand)
    values ('00000000-0000-4000-8000-0000000000e8', '00000000-0000-4000-8000-0000000000d1', 1, 100)$$,
  '55000', null, 'admin cannot insert a variant with stock');
reset role;
reset request.jwt.claims;

select set_config('inventory.' || 'allow_on_hand_repair', 'true', true);
select throws_ok(
  $$insert into public.product_variants (id, product_id, price, on_hand)
    values ('00000000-0000-4000-8000-0000000000e9', '00000000-0000-4000-8000-0000000000d1', 1, 100)$$,
  '55000', null, 'insert with stock is refused with allow_on_hand_repair true');
select set_config('inventory.' || 'allow_on_hand_repair', 'false', true);

create temp table temp_trigger_caller (val int);
create or replace function pg_temp.trg_insert_variant_caller()
returns trigger language plpgsql as $$
begin
  insert into public.product_variants (id, product_id, price, on_hand)
  values ('00000000-0000-4000-8000-0000000000ea', '00000000-0000-4000-8000-0000000000d1', 1, 100);
  return new;
end;
$$;
create trigger trg_test_nested_insert
before insert on temp_trigger_caller
for each row execute function pg_temp.trg_insert_variant_caller();

select throws_ok(
  $$insert into temp_trigger_caller (val) values (1)$$,
  '55000', null, 'insert with stock is refused from inside another trigger');

set local role service_role;
-- Staff may not change prices and have no insert policy on stock_movements, so these run as the
-- service role, the way the API does.
select lives_ok(
  $$insert into public.product_variants (id, product_id, price)
    values ('00000000-0000-4000-8000-0000000000e0', '00000000-0000-4000-8000-0000000000d1', 1)
    on conflict (id) do update set price = 7$$,
  'an upsert without on_hand still works');
select is(
  (select price from public.product_variants where id = '00000000-0000-4000-8000-0000000000e0'),
  7::numeric, 'and it updates the price');

-- Supported path: insert at 0, then a movement.
insert into public.product_variants (id, product_id, price)
values ('00000000-0000-4000-8000-0000000000e5', '00000000-0000-4000-8000-0000000000d1', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000000000e5', 5, 'manual_adjustment');
select is(
  (select on_hand from public.product_variants where id = '00000000-0000-4000-8000-0000000000e5'),
  5::numeric, 'a +5 movement moves on_hand to 5');
select is(
  (select count(*) from public.stock_movements where variant_id = '00000000-0000-4000-8000-0000000000e5'),
  1::bigint, 'with exactly one ledger row');

select * from finish();
rollback;
