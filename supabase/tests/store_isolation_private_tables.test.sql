-- #169: private tables (coupons, notifications, banners) across stores.
-- Admin of A never reads or writes B's rows, and anon with B's x-store-id header reads none of B's private rows (audit B4).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000b4', 'pgtap-iso-priv-b');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000e1', 'iso-priv-admin-a@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000000e1';
set local session_replication_role = origin;

insert into public.coupons (id, code, discount_type, discount_value, store_id) values
  ('00000000-0000-4000-8000-0000000000e2', 'ISOPRIV-A', 'percentage', 5, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000000e3', 'ISOPRIV-B', 'percentage', 5, '00000000-0000-4000-8000-0000000000b4');
insert into public.notifications (id, type, recipient, store_id) values
  ('00000000-0000-4000-8000-0000000000e4', 'iso', 'iso-priv-a', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000000e5', 'iso', 'iso-priv-b', '00000000-0000-4000-8000-0000000000b4');
insert into public.banners (id, title, store_id) values
  ('00000000-0000-4000-8000-0000000000e6', 'iso-priv-banner-b', '00000000-0000-4000-8000-0000000000b4');

-- anon with B's header: no coupon codes, no notifications of B.
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000000b4"}';
select is((select count(*) from public.notifications where recipient like 'iso-priv-%'), 0::bigint, 'anon + header B reads no notifications');
select is((select count(*) from public.coupons where code like 'ISOPRIV-%' and is_active is not true), 0::bigint, 'anon + header B reads no inactive coupons');
set local request.headers = '{}';
select is((select count(*) from public.notifications where recipient like 'iso-priv-%'), 0::bigint, 'anon without header reads no notifications');

-- admin of A, with and without B's header.
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000e1"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000000b4"}';
select is((select string_agg(code, ',') from public.coupons where code like 'ISOPRIV-%'), 'ISOPRIV-A', 'admin of A sees only A coupons even with header B');
select is((select count(*) from public.notifications where recipient like 'iso-priv-%' and store_id <> '00000000-0000-4000-8000-000000000001'), 0::bigint, 'admin of A sees no B notifications');
-- Since TR-2 no browser role writes coupons or banners at all, so these are refused outright.
select throws_ok($$update public.coupons set is_active = false where id = '00000000-0000-4000-8000-0000000000e3'$$,
  '42501', null, 'admin of A cannot update a B coupon');
select throws_ok($$delete from public.banners where id = '00000000-0000-4000-8000-0000000000e6'$$,
  '42501', null, 'admin of A cannot delete a B banner');
select throws_ok(
  $$insert into public.coupons (code, discount_type, discount_value, store_id) values ('ISOPRIV-X', 'percentage', 5, '00000000-0000-4000-8000-0000000000b4')$$,
  '42501', null, 'admin of A cannot insert a coupon into B');
reset role;
select is(
  (select count(*) from public.coupons c, public.banners b where c.id = '00000000-0000-4000-8000-0000000000e3' and c.is_active and b.id = '00000000-0000-4000-8000-0000000000e6'),
  1::bigint, 'B coupon and banner are untouched');

select * from finish();
rollback;
