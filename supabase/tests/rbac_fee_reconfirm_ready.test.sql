-- RBAC v1 (#544) integrated with #499: set_order_delivery_fee keeps the #499 rule (a fee raised on a ready_for_dispatch
-- order waits for the customer's yes) together with the #539 permission check (orders.delivery_fee).
-- Migration 20261221140000_rbac_fee_reconfirm_ready.sql. Ids use the prefix 00000000-0000-4000-8000-000005440. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000005440a01', 'fr-owner@example.invalid'),
  ('00000000-0000-4000-8000-000005440a02', 'fr-buyer@example.invalid'),
  ('00000000-0000-4000-8000-000005440a03', 'fr-courier@example.invalid'),
  ('00000000-0000-4000-8000-000005440a04', 'fr-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000005440a01';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-000005440a03';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id = '00000000-0000-4000-8000-000005440a04';
insert into public.orders (id, user_id, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, customer_name,
  customer_phone, delivery_address, courier_id) values
  ('00000000-0000-4000-8000-000005440c01', '00000000-0000-4000-8000-000005440a02', 'ready_for_dispatch', 50, 0, 5, 55,
   'Fee ready', '+994500054401', 'Baku', '00000000-0000-4000-8000-000005440a03');
set local session_replication_role = origin;

-- 1. The default role (Satıcı) has no orders.delivery_fee: refused with RB001.
select throws_ok($$select public.set_order_delivery_fee('00000000-0000-4000-8000-000005440a04',
  '00000000-0000-4000-8000-000005440c01', 15)$$, 'RB001', null, 'a seller without orders.delivery_fee cannot set the fee');

-- 2. The owner raises the fee on a ready order: the total the customer agreed to is kept for their yes (#499).
select null::void from public.set_order_delivery_fee('00000000-0000-4000-8000-000005440a01',
  '00000000-0000-4000-8000-000005440c01', 15);
select is((select confirmed_total from public.orders where id = '00000000-0000-4000-8000-000005440c01'), 55.00::numeric(10,2),
  'a fee raised on a ready_for_dispatch order keeps the total the customer agreed to');
select is((select total_azn from public.orders where id = '00000000-0000-4000-8000-000005440c01'), 65.00::numeric(10,2),
  'and the new total includes the new fee');

select * from finish();
rollback;
