-- Since TR-2 (2026-12-19) no browser role writes goods_receipts: staff and customers are refused by the missing
-- grant (42501), and drafts are created and edited through the API. The posting-field cases below now fail on
-- that grant too; the old "staff draft" policies were dropped in #540 F4 (rbac-v1 §9.4). The cases guard against
-- the grant coming back. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'staff@example.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'customer@example.invalid');
-- Roles are normally changed through set_user_role(); the fixture skips its triggers.
set local session_replication_role = replica;
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-0000000000a1';
set local session_replication_role = origin;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

select throws_ok(
  $$insert into public.goods_receipts (receipt_number, status) values ('T-CLEAN', 'draft')$$,
  '42501', null, 'staff cannot insert even a clean draft directly');

select throws_ok(
  $$update public.goods_receipts set note = 'updated draft' where receipt_number = 'T-CLEAN'$$,
  '42501', null, 'staff cannot update a draft directly');

select throws_ok(
  $$update public.goods_receipts set posted_by = '00000000-0000-4000-8000-0000000000a1' where receipt_number = 'T-CLEAN'$$,
  '42501', null, 'staff cannot update a draft to set posted_by');
select throws_ok(
  $$update public.goods_receipts set posted_at = now() where receipt_number = 'T-CLEAN'$$,
  '42501', null, 'staff cannot update a draft to set posted_at');
select throws_ok(
  $$update public.goods_receipts set transaction_id = gen_random_uuid() where receipt_number = 'T-CLEAN'$$,
  '42501', null, 'staff cannot update a draft to set transaction_id');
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
