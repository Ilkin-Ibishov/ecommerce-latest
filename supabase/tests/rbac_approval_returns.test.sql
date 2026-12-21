-- #539 F3 (docs/design-notes/rbac-v1.md §10.2, §4.3; S29, S41): the return row of the approval table. A holder of
-- refunds.approve posts a return directly and approves or rejects others' returns; an actor with only orders.manage or
-- counter.manage creates a waiting return (needs_owner) and settles only their own by exchange; an approver without
-- refunds.approve gets RB001. Ids use the prefix 00000000-0000-4000-8000-000005391..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-000005391a0' || n)::uuid, 'rbac-ret-' || n || '@example.invalid' from generate_series(1, 6) n;
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000005391a01';
update public.users set role = 'courier', store_role_id = null where id = '00000000-0000-4000-8000-000005391a06';
set local session_replication_role = origin;

create function pg_temp.u(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005391a' || n)::uuid $$;
create function pg_temp.s(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000005391d' || n)::uuid $$;
create function pg_temp.role(p_name text, p_keys text[]) returns uuid language plpgsql as $$
declare v uuid;
begin
  v := public.create_store_role(pg_temp.u('01'), p_name, null, 'seller', null);
  perform public.save_store_role(pg_temp.u('01'), v, p_name, null, p_keys);
  return v;
end $$;
create function pg_temp.seller_keys() returns text[] language sql as $$
  select array(select t.permission_key from public.role_template_permissions t where t.template_key = 'seller') $$;
-- 02 Seller (default role), 03 Seller + refunds.approve, 04 Seller + discounts.override, 05 order desk only
-- (orders.view, orders.manage): returns need orders.manage or counter.manage.
select public.set_user_role(pg_temp.u('01'), pg_temp.u('02'), 'staff');
select public.set_user_role(pg_temp.u('01'), pg_temp.u('03'), 'staff',
  pg_temp.role('R Qaytarma', pg_temp.seller_keys() || array['refunds.approve']));
select public.set_user_role(pg_temp.u('01'), pg_temp.u('04'), 'staff',
  pg_temp.role('R Endirim', pg_temp.seller_keys() || array['discounts.override']));
select public.set_user_role(pg_temp.u('01'), pg_temp.u('05'), 'staff', pg_temp.role('R Sifariş', array['orders.view', 'orders.manage']));

insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000005391b00', 'pgtap-rbac-returns', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000005391b01', '00000000-0000-4000-8000-000005391b00', 'RBAC-R1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000005391b01', 5, false);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000005391b01', 100, 'manual_adjustment');

create function pg_temp.sell(p_id uuid, p_user uuid) returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', 10,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-000005391b01'::uuid,
      'quantity', 1, 'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', 10))),
    'h-' || p_id, p_user) $$;
create function pg_temp.payload(p_sale uuid) returns jsonb language sql as $$
  select jsonb_build_object('source', 'counter_sale', 'sale_id', p_sale,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', 1, 'reason', 'change_of_mind'))) $$;
create function pg_temp.ret(p_sale uuid, p_user uuid, p_key text) returns jsonb language sql as $$
  select public.create_customer_return(pg_temp.payload(p_sale), p_key, 'h-' || p_key, p_user) $$;
create function pg_temp.num(p_sale uuid) returns bigint language sql as $$
  select sale_number from public.counter_sales where id = p_sale $$;
create temp table k (n text primary key, id uuid);
select pg_temp.sell(pg_temp.s(n::text), pg_temp.u('01')) from generate_series(10, 14) n;

-- Preview and create.
select is(public.preview_customer_return(pg_temp.payload(pg_temp.s('10')), pg_temp.u('02')) ->> 'waits_for_owner', 'true',
  'preview: a seller''s return will wait');
select is(public.preview_customer_return(pg_temp.payload(pg_temp.s('10')), pg_temp.u('03')) ->> 'waits_for_owner', 'false',
  'preview: a holder of refunds.approve posts directly');
insert into k select 'r1', (pg_temp.ret(pg_temp.s('10'), pg_temp.u('02'), 'rbac-r1') ->> 'id')::uuid;
select is((select status from public.customer_returns where id = (select id from k where n = 'r1')), 'needs_owner',
  'create: a seller''s return waits');
select is(pg_temp.ret(pg_temp.s('11'), pg_temp.u('03'), 'rbac-r2') ->> 'status', 'posted',
  'create: a holder of refunds.approve posts directly');
select is(pg_temp.ret(pg_temp.s('12'), pg_temp.u('05'), 'rbac-r3') ->> 'status', 'needs_owner',
  'create: orders.manage alone records a waiting return');
select throws_ok($$select pg_temp.ret(pg_temp.s('13'), pg_temp.u('06'), 'rbac-r4')$$, 'RB001', null,
  'create: a courier records no return');

-- Approve and reject.
select throws_ok($$select public.approve_customer_return((select id from k where n = 'r1'), pg_temp.u('02'))$$, 'RB001', null,
  'approve: the seller cannot approve');
select throws_ok($$select public.approve_customer_return((select id from k where n = 'r1'), pg_temp.u('04'))$$, 'RB001', null,
  'approve: an approver without refunds.approve gets RB001');
select is(public.approve_customer_return((select id from k where n = 'r1'), pg_temp.u('03')) ->> 'status', 'posted',
  'approve: a holder of refunds.approve approves');
select is((select resolved_by from public.customer_returns where id = (select id from k where n = 'r1')), pg_temp.u('03'),
  'approve: the approver is kept on the return');
insert into k select 'r5', (pg_temp.ret(pg_temp.s('13'), pg_temp.u('02'), 'rbac-r5') ->> 'id')::uuid;
select throws_ok(format('select public.reject_customer_return(%L, %L, %L)', (select id from k where n = 'r5'), 'no', pg_temp.u('04')),
  'RB001', null, 'reject: an approver without refunds.approve gets RB001');
select is(public.reject_customer_return((select id from k where n = 'r5'), 'no receipt', pg_temp.u('03')) ->> 'status', 'rejected',
  'reject: a holder of refunds.approve rejects');

-- Exchange: without refunds.approve only one's own return, settled with one's own new sale.
insert into k select 'r6', (pg_temp.ret(pg_temp.s('14'), pg_temp.u('02'), 'rbac-r6') ->> 'id')::uuid;
select pg_temp.sell(pg_temp.s('20'), pg_temp.u('04'));
select pg_temp.sell(pg_temp.s('21'), pg_temp.u('02'));
select throws_ok(format('select public.post_return_by_exchange(%L, %s, %L)', (select id from k where n = 'r6'),
  pg_temp.num(pg_temp.s('20')), pg_temp.u('04')), 'ST016', null, 'exchange: another seller''s return is not found');
select throws_ok(format('select public.post_return_by_exchange(%L, %s, %L)', (select id from k where n = 'r6'),
  pg_temp.num(pg_temp.s('20')), pg_temp.u('02')), 'ST181', null, 'exchange: a seller settles only with their own new sale');
select is(public.post_return_by_exchange((select id from k where n = 'r6'), pg_temp.num(pg_temp.s('20')), pg_temp.u('03')) ->> 'status',
  'posted', 'exchange: a holder of refunds.approve settles anyone''s return with anyone''s sale');
select throws_ok(format('select public.post_return_by_exchange(%L, %s, %L)', (select id from k where n = 'r6'),
  pg_temp.num(pg_temp.s('21')), pg_temp.u('06')), 'RB001', null, 'exchange: a courier has no key for it');

-- The approval keys never leak into the base keys.
select is(public.has_permission(pg_temp.u('02'), 'refunds.approve'), false, 'the Seller has no refunds.approve');
select is(public.has_permission(pg_temp.u('01'), 'refunds.approve'), true, 'the owner has refunds.approve');
select is((select count(*)::int from public.customer_returns
           where status = 'needs_owner' and created_by in (pg_temp.u('02'), pg_temp.u('05'))), 1,
  'only the order desk''s return still waits');
select * from finish();
rollback;
