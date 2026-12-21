-- pgTAP tests for ORD-016: cancelling an order releases coupon_usages and decrements coupons.used_count;
-- refused_at_delivery retains the coupon usage; used_count never drops below 0.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000e101', 'admin-cpn@example.invalid'),
  ('00000000-0000-4000-8000-00000000e102', 'cust-cpn@example.invalid');

set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-00000000e101';
set local session_replication_role = origin;

insert into public.coupons (id, code, discount_type, discount_value, max_uses, max_uses_per_user, used_count)
values ('00000000-0000-4000-8000-00000000e201', 'SAVE10-ORD016', 'percentage', 10, 5, 1, 2);

insert into public.orders (id, user_id, status, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, customer_name, customer_phone, delivery_address, coupon_id)
values
  ('00000000-0000-4000-8000-00000000e301', '00000000-0000-4000-8000-00000000e102', 'pending', 100, 10, null, 90, 'Buyer 1', '+994501112233', 'Baku', '00000000-0000-4000-8000-00000000e201'),
  ('00000000-0000-4000-8000-00000000e302', '00000000-0000-4000-8000-00000000e102', 'shipped', 100, 10, 5, 95, 'Buyer 2', '+994501112234', 'Baku', '00000000-0000-4000-8000-00000000e201');

insert into public.coupon_usages (coupon_id, user_id, order_id)
values
  ('00000000-0000-4000-8000-00000000e201', '00000000-0000-4000-8000-00000000e102', '00000000-0000-4000-8000-00000000e301'),
  ('00000000-0000-4000-8000-00000000e201', '00000000-0000-4000-8000-00000000e102', '00000000-0000-4000-8000-00000000e302');

set local role service_role;

-- 1. Cancel order 1 -> deletes coupon_usages row and decrements used_count 2 -> 1
select lives_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-00000000e301'::uuid, 'cancelled'::public.order_status, '00000000-0000-4000-8000-00000000e101'::uuid)$$,
  'set_order_status cancels order with coupon'
);
select is((select count(*)::integer from public.coupon_usages where order_id = '00000000-0000-4000-8000-00000000e301'), 0, 'cancelled order coupon_usages deleted');
select is((select used_count from public.coupons where id = '00000000-0000-4000-8000-00000000e201'), 1, 'coupon used_count decremented from 2 to 1');

-- 2. Refused at delivery retains coupon usage
select lives_ok(
  $$select * from public.set_order_status('00000000-0000-4000-8000-00000000e302'::uuid, 'refused_at_delivery'::public.order_status, '00000000-0000-4000-8000-00000000e101'::uuid)$$,
  'set_order_status refuses shipped order'
);
select is((select count(*)::integer from public.coupon_usages where order_id = '00000000-0000-4000-8000-00000000e302'), 1, 'refused order retains coupon_usages');
select is((select used_count from public.coupons where id = '00000000-0000-4000-8000-00000000e201'), 1, 'coupon used_count unchanged on refusal');

reset role;
select * from finish();
rollback;
