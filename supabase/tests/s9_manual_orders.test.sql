-- Slice S9 (docs/archive/tasks/s9-manual-orders.md AC 1-10, 16-17): manual phone/WhatsApp orders, the call log, transfers and
-- what a seller may read. Edits and "confirm again" (AC 11-15) are in s9_order_edit.test.sql. Ids use the prefix
-- 00000000-0000-4000-8000-000000091. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000091a01', 's9-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000091a02', 's9-seller@example.invalid'),
  ('00000000-0000-4000-8000-000000091a03', 's9-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000000091a04', 's9-courier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000091a01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000091a02';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-000000091a04';
set local session_replication_role = origin;
update public.site_settings set allow_negative_stock = false where store_id = '00000000-0000-4000-8000-000000000001';

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000091b00', 'pgtap-s9', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
select ('00000000-0000-4000-8000-000000091b0' || n)::uuid, '00000000-0000-4000-8000-000000091b00', 'S9-V' || n, 10, n = 1, true
from generate_series(1, 3) n;
select public.set_opening_cost(pv.id, 1) from public.product_variants pv where pv.product_id = '00000000-0000-4000-8000-000000091b00';
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000091b01', 5, 'manual_adjustment'),
  ('00000000-0000-4000-8000-000000091b02', 1, 'manual_adjustment');

-- A manual order by the seller: p_lines is [{"v": variant, "q": quantity}] at 10 a unit, fee 3.
create function pg_temp.manual(p_id uuid, p_lines jsonb, p_user uuid default null) returns uuid language sql as $$
  select public.place_manual_order(p_id, '00000000-0000-4000-8000-000000091a02', 'phone', 'Phone buyer',
    '+994500000091', 'Baku', (select sum((l->>'q')::int * 10) from jsonb_array_elements(p_lines) l),
    (select jsonb_agg(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000091b00', 'variant_id', l->>'v',
       'quantity', (l->>'q')::int, 'product_price_snapshot', 10, 'product_title_snapshot', 'S9 item',
       'variant_title_snapshot', null, 'sku_snapshot', null, 'line_total', (l->>'q')::int * 10))
     from jsonb_array_elements(p_lines) l), p_user, null, 3) $$;
create function pg_temp.online(p_id uuid) returns uuid language sql as $$
  select public.place_order(p_id, '00000000-0000-4000-8000-000000091a03', 'Buyer S9', '+994500000092', 'Baku',
    10, 0, 15, jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000000091b00',
      'variant_id', '00000000-0000-4000-8000-000000091b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'S9 item', 'variant_title_snapshot', null, 'sku_snapshot', null, 'line_total', 10)),
    null, 5, null) $$;
create function pg_temp.call(p_id uuid, p_outcome text, p_confirm boolean default false) returns jsonb language sql as $$
  select public.log_order_call(p_id, '00000000-0000-4000-8000-000000091a02', p_outcome, p_confirm) $$;
create function pg_temp.mark(p_id uuid) returns public.order_marks language sql as $$
  select * from public.order_marks where order_id = p_id $$;
create function pg_temp.holds(p_order uuid) returns integer language sql as $$
  select count(*)::int from public.reservations r join public.order_items oi on oi.id = r.order_item_id
  where oi.order_id = p_order and r.status = 'active' $$;

-- Schema and privileges.
select has_column('public', 'orders', 'source', 'orders say where they came from');
select is((select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'orders'
  and column_name = 'user_id'), 'YES', 'a manual order may have no customer account');
select is(has_function_privilege('store_api', 'public.place_manual_order(uuid, uuid, text, text, text, text, numeric, jsonb, uuid, text, numeric, jsonb, jsonb)', 'EXECUTE'),
  true, 'the API may place a manual order');
select is(has_function_privilege('authenticated', 'public.place_manual_order(uuid, uuid, text, text, text, text, numeric, jsonb, uuid, text, numeric, jsonb, jsonb)', 'EXECUTE'),
  false, 'a signed-in client may not');
select is(has_function_privilege('authenticated', 'public.log_order_call(uuid, uuid, text, boolean, text)', 'EXECUTE'),
  false, 'a signed-in client may not log a call');
select is(has_function_privilege('authenticated', 'public.record_order_transfer(uuid, uuid, numeric, text)', 'EXECUTE'),
  false, 'a signed-in client may not record a transfer');
select is(has_function_privilege('authenticated', 'public.void_order_transfer(uuid, uuid, uuid, text)', 'EXECUTE'),
  false, 'a signed-in client may not void a transfer');
select throws_ok($$insert into public.orders (user_id, customer_name, customer_phone, delivery_address, subtotal_azn,
  total_azn) values (null, 'X', '1', 'Baku', 1, 1)$$, '23514', null, 'an online order needs its customer account');

-- AC1-2: a manual order starts phone_verified, with its source, who entered it, holds and one history row.
select lives_ok($$select pg_temp.manual('00000000-0000-4000-8000-000000091c01', '[{"v":"00000000-0000-4000-8000-000000091b01","q":2}]')$$,
  'AC1 a phone order for 2 of 5 is placed');
select is((select row(status, source, entered_by, user_id, subtotal_azn, delivery_fee_azn, total_azn)::text
  from public.orders where id = '00000000-0000-4000-8000-000000091c01'),
  '(phone_verified,phone,00000000-0000-4000-8000-000000091a02,,20.00,3.00,23.00)', 'AC1 status, source, staff, prices and total');
select is((select array_agg(coalesce(old_status, '-') || '>' || new_status) from public.order_status_history
  where order_id = '00000000-0000-4000-8000-000000091c01'), array['->phone_verified'], 'AC1 one history row');
select is(pg_temp.holds('00000000-0000-4000-8000-000000091c01'), 1, 'AC1 the line holds its stock');
select throws_ok($$select pg_temp.manual('00000000-0000-4000-8000-000000091c02', '[{"v":"00000000-0000-4000-8000-000000091b02","q":2}]')$$,
  'ST014', null, 'AC2 more than available is refused');
select is((select count(*)::int from public.orders where id = '00000000-0000-4000-8000-000000091c02'), 0,
  'AC2 nothing is kept of a refused order');
select throws_ok($$select public.place_manual_order('00000000-0000-4000-8000-000000091c03', '00000000-0000-4000-8000-000000091a02',
  'online', 'X', '1', 'Baku', 10, '[{"product_id":"00000000-0000-4000-8000-000000091b00","quantity":1,"product_price_snapshot":10,"line_total":10}]')$$,
  '22023', null, 'AC1 a manual order comes by phone or whatsapp');
select throws_ok($$select public.place_manual_order('00000000-0000-4000-8000-000000091c03', '00000000-0000-4000-8000-000000091a02',
  'phone', 'X', '1', 'Baku', 9, '[{"product_id":"00000000-0000-4000-8000-000000091b00","quantity":1,"product_price_snapshot":10,"line_total":9}]')$$,
  '22023', null, 'AC1 a line total is its price times its quantity');
select lives_ok($$select pg_temp.manual('00000000-0000-4000-8000-000000091c04', '[{"v":"00000000-0000-4000-8000-000000091b01","q":1}]',
  '00000000-0000-4000-8000-000000091a03')$$, 'AC4 a manual order may link the customer account');

-- AC5-7: calls.
select lives_ok($$select pg_temp.online('00000000-0000-4000-8000-000000091c10')$$, 'an online order is pending');
select lives_ok($$select pg_temp.call('00000000-0000-4000-8000-000000091c10', 'no_answer')$$, 'AC5 a call without an answer is kept');
select is((select row(outcome, called_by)::text from public.order_calls where order_id = '00000000-0000-4000-8000-000000091c10'),
  '(no_answer,00000000-0000-4000-8000-000000091a02)', 'AC5 the call keeps its outcome and who called');
select is((pg_temp.mark('00000000-0000-4000-8000-000000091c10')).no_answer, false, 'AC6 one call is not "no answer"');
select pg_temp.call('00000000-0000-4000-8000-000000091c10', 'no_answer');
select pg_temp.call('00000000-0000-4000-8000-000000091c10', 'no_answer');
select is((pg_temp.mark('00000000-0000-4000-8000-000000091c10')).no_answer, true, 'AC6 three calls without an answer mark it');
select throws_ok($$update public.order_calls set note = 'x' where order_id = '00000000-0000-4000-8000-000000091c10'$$,
  'OR009', null, 'AC5 a call is never changed');
select throws_ok($$delete from public.order_calls where order_id = '00000000-0000-4000-8000-000000091c10'$$,
  'OR009', null, 'AC5 a call is never deleted');
select throws_ok($$select pg_temp.call('00000000-0000-4000-8000-000000091c10', 'no_answer', true)$$,
  'OR004', null, 'AC7 only an answered call confirms');
select lives_ok($$select pg_temp.call('00000000-0000-4000-8000-000000091c10', 'answered', true)$$, 'AC7 an answered call confirms');
select is((select status::text from public.orders where id = '00000000-0000-4000-8000-000000091c10'), 'phone_verified',
  'AC7 the order is phone_verified');
select is((select count(*)::int from public.order_status_history where order_id = '00000000-0000-4000-8000-000000091c10'
  and old_status = 'pending' and new_status = 'phone_verified'), 1, 'AC7 the move is in the history');
select is((pg_temp.mark('00000000-0000-4000-8000-000000091c10')).unanswered_calls, 0, 'AC6 an answer resets the count');
select throws_ok($$select pg_temp.call('00000000-0000-4000-8000-000000091c10', 'answered', true)$$,
  'OR004', null, 'AC7 a phone_verified order is not confirmed again by a call');

-- AC8-10: transfers on the 23.00 order.
select lives_ok($$select public.record_order_transfer('00000000-0000-4000-8000-000000091c01', '00000000-0000-4000-8000-000000091a02', 20, 'card')$$,
  'AC8 a transfer of 20 is kept');
select is((select row(m.paid_by_transfer, m.to_collect)::text from public.order_marks m
  where m.order_id = '00000000-0000-4000-8000-000000091c01'), '(20.00,3.00)', 'AC8 the courier collects the 3 left');
select throws_ok($$select public.record_order_transfer('00000000-0000-4000-8000-000000091c01', '00000000-0000-4000-8000-000000091a02', 3.01, null)$$,
  'OR006', null, 'AC9 transfers above the total are refused');
select throws_ok($$select public.record_order_transfer('00000000-0000-4000-8000-000000091c01', '00000000-0000-4000-8000-000000091a02', 0.001, null)$$,
  '22023', null, 'AC8 an amount is in qəpik');
select throws_ok($$update public.order_transfers set amount = 1 where order_id = '00000000-0000-4000-8000-000000091c01'$$,
  'OR009', null, 'AC10 a transfer amount never changes');
select throws_ok($$delete from public.order_transfers where order_id = '00000000-0000-4000-8000-000000091c01'$$,
  'OR009', null, 'AC10 a transfer is never deleted');
select lives_ok($$select public.void_order_transfer('00000000-0000-4000-8000-000000091c01', (select id from public.order_transfers where order_id = '00000000-0000-4000-8000-000000091c01'),
  '00000000-0000-4000-8000-000000091a01', 'typed twice')$$, 'AC10 the owner voids it with a reason');
select is((pg_temp.mark('00000000-0000-4000-8000-000000091c01')).to_collect, 23.00::numeric, 'AC10 a void transfer does not count');
select throws_ok($$select public.void_order_transfer('00000000-0000-4000-8000-000000091c01', (select id from public.order_transfers where order_id = '00000000-0000-4000-8000-000000091c01'),
  '00000000-0000-4000-8000-000000091a01', 'again')$$, 'OR007', null, 'AC10 a transfer is voided once');
select throws_ok($$select public.void_order_transfer('00000000-0000-4000-8000-000000091c10', (select id from public.order_transfers
  where order_id = '00000000-0000-4000-8000-000000091c01'), '00000000-0000-4000-8000-000000091a01', 'x')$$, 'OR012', null,
  'AC10 a transfer is voided only on its own order');
select pg_temp.call('00000000-0000-4000-8000-000000091c04', 'answered');
select public.set_order_status('00000000-0000-4000-8000-000000091c04', 'cancelled', '00000000-0000-4000-8000-000000091a01');
select throws_ok($$select public.record_order_transfer('00000000-0000-4000-8000-000000091c04', '00000000-0000-4000-8000-000000091a02', 1, null)$$,
  'OR005', null, 'AC8 a cancelled order takes no transfer');
select throws_ok($$select pg_temp.call('00000000-0000-4000-8000-000000091c04', 'answered')$$, 'OR003', null,
  'AC5 a cancelled order takes no call');

-- AC17: a seller reads orders, lines, history, calls and transfers; a courier and a customer do not see the calls.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000091a02","role":"authenticated"}';
select is((select count(*)::int from public.orders where id in ('00000000-0000-4000-8000-000000091c01', '00000000-0000-4000-8000-000000091c10')),
  2, 'AC17 a seller reads the orders');
select is((select count(*)::int from public.order_items where order_id = '00000000-0000-4000-8000-000000091c10'), 1,
  'AC17 a seller reads the lines');
select is((select count(*)::int from public.order_calls where order_id = '00000000-0000-4000-8000-000000091c10'), 4,
  'AC17 a seller reads the calls');
select is((select count(*)::int from public.order_marks where order_id = '00000000-0000-4000-8000-000000091c01'), 1,
  'AC17 a seller reads the marks');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000091a04","role":"authenticated"}';
select is((select count(*)::int from public.order_calls), 0, 'AC16 a courier reads no calls');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000091a03","role":"authenticated"}';
select is((select count(*)::int from public.order_transfers), 0, 'AC16 a customer reads no transfers');
reset role;

select * from finish();
rollback;
