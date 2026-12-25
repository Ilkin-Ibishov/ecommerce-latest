-- #715: every order gets a running number per store from 1001, given by the database, never changed, and the audit
-- log names an order by it. Ids use the prefix 00000000-0000-4000-8000-0000000715..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000715' || lpad(n::text, 2, '0'))::uuid $$;

insert into public.stores (id, slug) values (pg_temp.id(1), 'pgtap-715-a'), (pg_temp.id(2), 'pgtap-715-b');
insert into auth.users (id, email, raw_app_meta_data) values
  (pg_temp.id(11), 's715-a@example.invalid', jsonb_build_object('store_id', pg_temp.id(1))),
  (pg_temp.id(12), 's715-b@example.invalid', jsonb_build_object('store_id', pg_temp.id(2)));

insert into public.orders (id, store_id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(21), pg_temp.id(1), pg_temp.id(11), 'A', '+994500000715', 'x', 10, 10);
insert into public.orders (id, store_id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn, order_number)
values (pg_temp.id(22), pg_temp.id(1), pg_temp.id(11), 'A', '+994500000715', 'x', 10, 10, 5);
insert into public.orders (id, store_id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(23), pg_temp.id(2), pg_temp.id(12), 'B', '+994500000715', 'x', 10, 10);

select is((select order_number from public.orders where id = pg_temp.id(21)), 1001::bigint, 'a store''s first order is #1001');
select is((select order_number from public.orders where id = pg_temp.id(22)), 1002::bigint,
          'the next order takes the next number, whatever number the writer gave');
select is((select order_number from public.orders where id = pg_temp.id(23)), 1001::bigint, 'each store counts on its own');

select throws_ok($$update public.orders set order_number = 1009 where id = pg_temp.id(21)$$, '42501', null,
                 'an order number never changes');
update public.orders set notes = 'call first' where id = pg_temp.id(21);
select is((select order_number from public.orders where id = pg_temp.id(21)), 1001::bigint,
          'any other change keeps the number');

-- An order whose transaction fails gives its number back.
savepoint s715;
insert into public.orders (id, store_id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(24), pg_temp.id(1), pg_temp.id(11), 'A', '+994500000715', 'x', 10, 10);
rollback to savepoint s715;
insert into public.orders (id, store_id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(25), pg_temp.id(1), pg_temp.id(11), 'A', '+994500000715', 'x', 10, 10);
select is((select order_number from public.orders where id = pg_temp.id(25)), 1003::bigint, 'a failed order leaves no gap');

-- A test or tool that writes with triggers off still gets a number.
set local session_replication_role = replica;
insert into public.orders (id, store_id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(26), pg_temp.id(1), pg_temp.id(11), 'A', '+994500000715', 'x', 10, 10);
set local session_replication_role = origin;
select is((select order_number from public.orders where id = pg_temp.id(26)), 1004::bigint,
          'an order written with triggers off gets the next number too');

select is(public.audit_entity_label_in(pg_temp.id(1), 'order', pg_temp.id(22)), '#1002', 'the audit log names an order by its number');

select is(has_function_privilege('authenticated', 'public.trg_orders_number()', 'EXECUTE'), false,
          'the numbering trigger is not callable by clients');
select is(has_function_privilege('anon', 'public.trg_orders_number()', 'EXECUTE'), false,
          'the numbering trigger is not callable by anon');

select * from finish();
rollback;
