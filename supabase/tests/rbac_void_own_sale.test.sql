-- RBAC v1 QA finding DEF-1 (epic #544, rbac-v1 §10.2): a seller voids or withdraws their own sale waiting for approval
-- only while they hold counter.manage. Migration 20261221140100_rbac_void_own_sale_needs_counter_manage.sql.
-- Ids use the prefix 00000000-0000-4000-8000-000005441..; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-000005441a0' || n)::uuid, 'rbac-void-' || n || '@example.invalid' from generate_series(1, 4) n;
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000005441a01';
set local session_replication_role = origin;

create function pg_temp.u(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005441a' || n)::uuid $$;
create function pg_temp.s(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005441d' || n)::uuid $$;
-- 02, 03, 04: sellers in the default role (Satıcı).
select public.set_user_role(pg_temp.u('01'), pg_temp.u('02'), 'staff');
select public.set_user_role(pg_temp.u('01'), pg_temp.u('03'), 'staff');
select public.set_user_role(pg_temp.u('01'), pg_temp.u('04'), 'staff');

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000005441b00', 'pgtap-rbac-void', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000005441b01', '00000000-0000-4000-8000-000005441b00', 'RBAC-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000005441b01', 5, false);
select public.set_variant_stock_safe('00000000-0000-4000-8000-000005441b01', 100, pg_temp.u('01'));

-- A 40% cut by a seller: the sale waits for approval (needs_owner, reason approval).
create function pg_temp.sell(p_id uuid, p_user uuid) returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', 60, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', 60,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-000005441b01'::uuid,
      'quantity', 10, 'charged_unit_price', 6, 'bundle_id', null, 'net_line_total', 60))),
    'h-' || p_id, p_user) $$;
select is(pg_temp.sell(pg_temp.s('01'), pg_temp.u('02')) ->> 'status', 'needs_owner', 'a seller''s 40% cut waits');
select pg_temp.sell(pg_temp.s('02'), pg_temp.u('03'));
select pg_temp.sell(pg_temp.s('03'), pg_temp.u('04'));

-- The owner moves seller 03 to a role without counter.manage (orders.view only) and makes seller 04 a customer.
select public.create_store_role(pg_temp.u('01'), 'T Sifariş baxışı', null, 'seller', null);
select public.save_store_role(pg_temp.u('01'),
  (select id from public.store_roles where name = 'T Sifariş baxışı'), 'T Sifariş baxışı', null, array['orders.view']);
select public.assign_store_role(pg_temp.u('01'), pg_temp.u('03'),
  (select id from public.store_roles where name = 'T Sifariş baxışı'));
select public.set_user_role(pg_temp.u('01'), pg_temp.u('04'), 'customer');

select throws_ok($$select public.void_counter_sale('00000000-0000-4000-8000-000005441d02', 'mine', '00000000-0000-4000-8000-000005441a03')$$,
  'RB001', null, 'a seller moved to a role without counter.manage cannot void their own waiting sale');
select throws_ok($$select public.withdraw_counter_sale('00000000-0000-4000-8000-000005441d02', '00000000-0000-4000-8000-000005441a03')$$,
  'RB001', null, 'nor withdraw it');
select throws_ok($$select public.void_counter_sale('00000000-0000-4000-8000-000005441d03', 'mine', '00000000-0000-4000-8000-000005441a04')$$,
  'RB001', null, 'a seller made a customer cannot void their old waiting sale');
select is(public.void_counter_sale(pg_temp.s('01'), 'mine', pg_temp.u('02')) ->> 'status', 'voided',
  'a seller who still holds counter.manage voids their own waiting sale');
select is(public.void_counter_sale(pg_temp.s('02'), 'not today', pg_temp.u('01')) ->> 'status', 'voided',
  'the owner (refunds.approve) voids any waiting sale');

select * from finish();
rollback;
