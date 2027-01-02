-- EARN-02: a seller who collected cash stays settleable after the credited carrier changes.
-- A delivered order with no recorded carrier stays settleable after a carrier is set.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e0501', 'earn02-cash-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0502', 'earn02-cash-seller@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0503', 'earn02-cash-buyer@example.invalid'),
  ('00000000-0000-4000-8000-0000000e0504', 'earn02-cash-courier@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null
  where id = '00000000-0000-4000-8000-0000000e0501';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id = '00000000-0000-4000-8000-0000000e0502';
update public.users set role = 'courier', store_role_id = null
  where id = '00000000-0000-4000-8000-0000000e0504';
set local session_replication_role = origin;

select public.start_cash_box('{"100":1}'::jsonb, '00000000-0000-4000-8000-0000000e0501')
  where not exists (select 1 from public.cash_closes where kind = 'start');

set local session_replication_role = replica;
insert into public.orders (
  id, user_id, status, source, customer_name, customer_phone, delivery_address,
  subtotal_azn, discount_azn, delivery_fee_azn, total_azn, carrier_user_id, courier_id, delivery_kind
) values
  ('00000000-0000-4000-8000-0000000e0511', '00000000-0000-4000-8000-0000000e0503', 'delivered', 'online',
   'Buyer', '+994500000501', 'Baku', 25, 0, 0, 25,
   '00000000-0000-4000-8000-0000000e0502', null, 'own_courier'),
  ('00000000-0000-4000-8000-0000000e0512', '00000000-0000-4000-8000-0000000e0503', 'delivered', 'online',
   'Buyer', '+994500000502', 'Baku', 20, 0, 0, 20,
   '00000000-0000-4000-8000-0000000e0502', null, 'own_courier'),
  ('00000000-0000-4000-8000-0000000e0513', '00000000-0000-4000-8000-0000000e0503', 'delivered', 'online',
   'Buyer', '+994500000503', 'Baku', 10, 0, 0, 10,
   null, null, 'own_courier');
insert into public.order_status_history (order_id, old_status, new_status, changed_by, changed_at)
values
  ('00000000-0000-4000-8000-0000000e0511', 'shipped', 'delivered',
   '00000000-0000-4000-8000-0000000e0502', now()),
  ('00000000-0000-4000-8000-0000000e0512', 'shipped', 'delivered',
   '00000000-0000-4000-8000-0000000e0502', now()),
  ('00000000-0000-4000-8000-0000000e0513', 'shipped', 'delivered',
   '00000000-0000-4000-8000-0000000e0501', now());
set local session_replication_role = origin;

select public.change_order_carrier('00000000-0000-4000-8000-0000000e0511',
  '00000000-0000-4000-8000-0000000e0504', 'wrong carrier credited',
  '00000000-0000-4000-8000-0000000e0501');
select ok(exists (
  select 1 from public.courier_cash_debts(public.default_store_id()) d
  where d.courier_id = '00000000-0000-4000-8000-0000000e0502'),
  'a seller who collected cash stays on the settle list after the carrier changes');
select ok(exists (
  select 1 from jsonb_array_elements(
    public.courier_held_summary('00000000-0000-4000-8000-0000000e0501')) h
  where h ->> 'courier_id' = '00000000-0000-4000-8000-0000000e0502'
    and (h ->> 'total')::numeric = 45),
  'held cash still names the seller and includes the unhanded amount');
select throws_ok($$select public.record_courier_handover(
    '00000000-0000-4000-8000-0000000e0504',
    '[{"order_id":"00000000-0000-4000-8000-0000000e0511","method":"cash"}]'::jsonb,
    25, null, null, '00000000-0000-4000-8000-0000000e0501')$$,
  'ST141', null, 'the new carrier cannot hand over cash the seller collected');
select lives_ok($$select public.record_courier_handover(
    '00000000-0000-4000-8000-0000000e0502',
    '[{"order_id":"00000000-0000-4000-8000-0000000e0511","method":"cash"}]'::jsonb,
    25, null, null, '00000000-0000-4000-8000-0000000e0501')$$,
  'the seller who collected the cash can still hand it over');

select lives_ok($$select public.record_courier_handover(
    '00000000-0000-4000-8000-0000000e0502',
    '[{"order_id":"00000000-0000-4000-8000-0000000e0512","method":"cash"}]'::jsonb,
    15, null, null, '00000000-0000-4000-8000-0000000e0501')$$,
  'the seller can hand over part of the cash still held');
select public.change_order_carrier('00000000-0000-4000-8000-0000000e0512',
  '00000000-0000-4000-8000-0000000e0504', 'credit moved after a short hand-over',
  '00000000-0000-4000-8000-0000000e0501');
select is((
  select d.balance from public.courier_cash_debts(public.default_store_id()) d
  where d.courier_id = '00000000-0000-4000-8000-0000000e0502'),
  5.00::numeric, 'a short hand-over stays on the seller after the carrier changes');

select public.change_order_carrier('00000000-0000-4000-8000-0000000e0513',
  '00000000-0000-4000-8000-0000000e0504', 'carrier was missing',
  '00000000-0000-4000-8000-0000000e0501');
select lives_ok($$select public.record_courier_handover(
    '00000000-0000-4000-8000-0000000e0504',
    '[{"order_id":"00000000-0000-4000-8000-0000000e0513","method":"cash"}]'::jsonb,
    10, null, null, '00000000-0000-4000-8000-0000000e0501')$$,
  'cash on an order that had no carrier can still be handed over');

select * from finish();
rollback;
