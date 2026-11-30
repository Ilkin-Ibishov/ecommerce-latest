-- Staff may create draft receipts, but never one that already carries posting fields: only
-- post_goods_receipt() may write those. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'staff@example.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'customer@example.invalid');
-- Roles are normally changed through set_user_role(); the fixture skips its triggers.
set local session_replication_role = replica;
update public.users set role = 'staff' where id = '00000000-0000-4000-8000-0000000000a1';
set local session_replication_role = origin;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

select lives_ok(
  $$insert into public.goods_receipts (receipt_number, status) values ('T-CLEAN', 'draft')$$,
  'staff can insert a clean draft');
select throws_ok(
  $$insert into public.goods_receipts (receipt_number, status, posted_by)
    values ('T-BY', 'draft', '00000000-0000-4000-8000-0000000000a1')$$,
  '42501', null, 'staff cannot insert a draft with posted_by set');
select throws_ok(
  $$insert into public.goods_receipts (receipt_number, status, posted_at) values ('T-AT', 'draft', now())$$,
  '42501', null, 'staff cannot insert a draft with posted_at set');
select throws_ok(
  $$insert into public.goods_receipts (receipt_number, status, transaction_id)
    values ('T-TX', 'draft', gen_random_uuid())$$,
  '42501', null, 'staff cannot insert a draft with transaction_id set');
select throws_ok(
  $$insert into public.goods_receipts (receipt_number, status) values ('T-POSTED', 'posted')$$,
  '42501', null, 'staff cannot insert a posted receipt');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
select throws_ok(
  $$insert into public.goods_receipts (receipt_number, status) values ('T-CUSTOMER', 'draft')$$,
  '42501', null, 'a customer cannot insert a receipt');

select * from finish();
rollback;
