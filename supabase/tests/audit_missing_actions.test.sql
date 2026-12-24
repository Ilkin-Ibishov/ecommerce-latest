-- #653: address and delivery window changes, and discounted till sales, reach Kim nə etdi in the same transaction.
-- Ids use the prefix 00000000-0000-4000-8000-0000000653. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000065301', 'a653-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000065302', 'a653-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000065301';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000065310', 'pgtap-a653', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000000065311', '00000000-0000-4000-8000-000000065310', 'A653-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000065311', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000000065311', 20, 'manual_adjustment');

select public.place_order('00000000-0000-4000-8000-000000065320'::uuid, '00000000-0000-4000-8000-000000065302'::uuid,
  'Buyer', '+994500006530', 'Nizami 3', 10, 0, 10,
  jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000065310',
    'variant_id', '00000000-0000-4000-8000-000000065311', 'quantity', 1, 'product_price_snapshot', 10,
    'product_title_snapshot', 'K', 'variant_title_snapshot', null, 'sku_snapshot', null, 'line_total', 10)),
  null, 0, null, '{"floor":"2"}');

-- Address: old → new of the changed keys only, with the reason.
select public.change_order_address('00000000-0000-4000-8000-000000065320', '00000000-0000-4000-8000-000000065301',
  '{"delivery_address":"Füzuli 10","floor":"5"}', 'customer called');
select is(
  (select changes -> 'changes' from public.audit_log where action = 'change_order_address'
     and entity_id = '00000000-0000-4000-8000-000000065320'),
  '{"delivery_address":["Nizami 3","Füzuli 10"],"floor":["2","5"]}'::jsonb,
  'an address change keeps old and new of each changed field');
select is(
  (select changes ->> 'reason' from public.audit_log where action = 'change_order_address'
     and entity_id = '00000000-0000-4000-8000-000000065320'),
  'customer called', 'the reason is kept');

-- Delivery window.
select public.set_order_delivery_window('00000000-0000-4000-8000-000000065320', '00000000-0000-4000-8000-000000065301',
  ((now() at time zone 'Asia/Baku')::date + 2), '10:00', '12:00');
select is(
  (select changes -> 'changes' -> 'delivery_slot_start' -> 1 from public.audit_log where action = 'set_order_delivery_window'
     and entity_id = '00000000-0000-4000-8000-000000065320'),
  '"10:00"'::jsonb, 'a window change keeps the new hours');
select ok(
  (select actor_id = '00000000-0000-4000-8000-000000065301' from public.audit_log where action = 'set_order_delivery_window'
     and entity_id = '00000000-0000-4000-8000-000000065320'), 'the line names who set it');

-- Till: a sale below list price gets a line, a sale at list price does not.
set local role service_role;
select public.post_counter_sale(jsonb_build_object(
  'id', '00000000-0000-4000-8000-000000065330'::uuid, 'sold_at', '2026-12-24T10:00:00Z', 'payment_method', 'cash',
  'total_amount', 8.00, 'displayed_total', 8.00,
  'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-000000065311'::uuid,
    'quantity', 1, 'charged_unit_price', 8.00, 'bundle_id', null, 'net_line_total', 8.00))),
  'hash-a653-1', '00000000-0000-4000-8000-000000065301'::uuid);
select public.post_counter_sale(jsonb_build_object(
  'id', '00000000-0000-4000-8000-000000065331'::uuid, 'sold_at', '2026-12-24T10:05:00Z', 'payment_method', 'cash',
  'total_amount', 10.00, 'displayed_total', 10.00,
  'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-000000065311'::uuid,
    'quantity', 1, 'charged_unit_price', 10.00, 'bundle_id', null, 'net_line_total', 10.00))),
  'hash-a653-2', '00000000-0000-4000-8000-000000065301'::uuid);
reset role;
-- The check runs at commit; this test rolls back, so it is run now.
set constraints public.audit_discounted_counter_sale immediate;

select is(
  (select (changes ->> 'below_list')::numeric from public.audit_log where action = 'discounted_counter_sale'
     and entity_id = '00000000-0000-4000-8000-000000065330'),
  2.00, 'a sale below list price logs how much below');
select is(
  (select (changes ->> 'discounted_lines')::int from public.audit_log where action = 'discounted_counter_sale'
     and entity_id = '00000000-0000-4000-8000-000000065330'),
  1, 'and how many lines');
select is(
  (select count(*)::int from public.audit_log where action = 'discounted_counter_sale'
     and entity_id = '00000000-0000-4000-8000-000000065331'),
  0, 'a sale at list price writes no line');
select is(
  (select changes ->> 'label' from public.audit_log where action = 'discounted_counter_sale'
     and entity_id = '00000000-0000-4000-8000-000000065330'),
  (select '#' || sale_number::text from public.counter_sales where id = '00000000-0000-4000-8000-000000065330'),
  'the line carries the sale number');

select * from finish();
rollback;
