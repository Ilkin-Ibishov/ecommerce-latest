-- #353: the margin report takes a returned line that moved no stock (a service) off revenue and units, and still nets a
-- tracked return through its stock movement. Ids use the prefix 00000000-0000-4000-8000-0000001353..; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000135301', 'x353-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000135301';
set local session_replication_role = origin;

-- v1 tracked (price 10, cost 5, 100 in stock), v2 a service (price 10, not tracked).
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000135b00', 'pgtap-x353', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-000000135b01', '00000000-0000-4000-8000-000000135b00', 'X353-V1', 10, true, true),
  ('00000000-0000-4000-8000-000000135b02', '00000000-0000-4000-8000-000000135b00', 'X353-V2', 10, false, false);
select public.set_opening_cost('00000000-0000-4000-8000-000000135b01', 5, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000135b01', 100, 'manual_adjustment');

create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000135b0' || n)::uuid $$;
create function pg_temp.sell(p_id uuid, p_n int, p_q int) returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * 10, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * 10,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', pg_temp.v(p_n), 'quantity', p_q,
      'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', p_q * 10))),
    'h-' || p_id, '00000000-0000-4000-8000-000000135301') $$;
create function pg_temp.ret(p_sale uuid, p_q int, p_key text) returns jsonb language sql as $$
  select public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', p_sale,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', p_q, 'reason', 'change_of_mind'))),
    p_key, 'h-' || p_key, '00000000-0000-4000-8000-000000135301') $$;
create function pg_temp.rev(n int) returns numeric language sql as $$
  select coalesce((select r.revenue from public.get_margin_report(now() - interval '1 day', now() + interval '1 day') r
                   where r.variant_id = pg_temp.v(n)), 0) $$;
create function pg_temp.units(n int) returns numeric language sql as $$
  select coalesce((select r.units_sold from public.get_margin_report(now() - interval '1 day', now() + interval '1 day') r
                   where r.variant_id = pg_temp.v(n)), 0) $$;

select lives_ok($$select pg_temp.sell('00000000-0000-4000-8000-000000135d01', 2, 2)$$, 'two services sold for 20');
select lives_ok($$select pg_temp.ret('00000000-0000-4000-8000-000000135d01', 1, 'x353-k1')$$, 'one service comes back');
-- The report runs as store_api and sees the store the claims name.
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is(pg_temp.rev(2), 10.00, 'the returned service comes off revenue');
select is(pg_temp.units(2), 1::numeric, 'and off units sold');
reset request.jwt.claims;

select lives_ok($$select pg_temp.sell('00000000-0000-4000-8000-000000135d02', 1, 2); select pg_temp.ret('00000000-0000-4000-8000-000000135d02', 1, 'x353-k2')$$,
  'two tracked units sold, one comes back');
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';
select is(pg_temp.rev(1), 10.00, 'a tracked return still nets once, through its stock movement');

select * from finish();
rollback;
