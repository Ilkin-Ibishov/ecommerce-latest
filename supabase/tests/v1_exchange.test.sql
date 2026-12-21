-- #349 (rules §5): an exchange where no money goes out needs no approval. A seller's waiting till return posts at once
-- when a new sale by the same seller takes at least what the return gives back, the same way.
-- Ids use the prefix 00000000-0000-4000-8000-0000001349..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000134901', 'x349-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000134902', 'x349-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000000134901';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id) where id = '00000000-0000-4000-8000-000000134902';
set local session_replication_role = origin;

-- v1 tracked (price 10, cost 5, 100 in stock), v3 tracked (price 15, cost 8, 50).
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000000134b00', 'pgtap-x349', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-000000134b01', '00000000-0000-4000-8000-000000134b00', 'X349-V1', 10, true, true),
  ('00000000-0000-4000-8000-000000134b03', '00000000-0000-4000-8000-000000134b00', 'X349-V3', 15, false, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000134b01', 5, false);
select public.set_opening_cost('00000000-0000-4000-8000-000000134b03', 8, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-000000134b01', 100, 'manual_adjustment'),
  ('00000000-0000-4000-8000-000000134b03', 50, 'manual_adjustment');

create function pg_temp.u(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000001349' || n)::uuid $$;
create function pg_temp.v(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000134b0' || n)::uuid $$;
create function pg_temp.s(n text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000134d' || n)::uuid $$;
create function pg_temp.on_hand(n int) returns numeric language sql as $$
  select on_hand from public.product_variants where id = pg_temp.v(n) $$;
create function pg_temp.sell(p_id uuid, p_user uuid, p_n int, p_q int, p_p numeric, p_extra jsonb)
returns jsonb language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', p_id, 'sold_at', now(), 'payment_method', 'cash', 'note', null,
    'displayed_total', p_q * p_p, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', p_q * p_p,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', pg_temp.v(p_n), 'quantity', p_q,
      'charged_unit_price', p_p, 'bundle_id', null, 'net_line_total', p_q * p_p))) || p_extra,
    'h-' || p_id, p_user) $$;
create function pg_temp.ret(p_sale uuid, p_q int, p_user uuid, p_key text) returns jsonb language sql as $$
  select public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', p_sale,
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', p_q, 'reason', 'change_of_mind'))),
    p_key, 'h-' || p_key, p_user) $$;
create function pg_temp.num(p_sale uuid) returns bigint language sql as $$
  select sale_number from public.counter_sales where id = p_sale $$;
create temp table k (name text primary key, id uuid);

-- A seller sells 2 by cash and takes 1 back: the return waits.
select lives_ok($$select pg_temp.sell(pg_temp.s('01'), pg_temp.u('02'), 1, 2, 10, '{}')$$, 'a seller sells 2 for 20');
insert into k values ('r1', (pg_temp.ret(pg_temp.s('01'), 1, pg_temp.u('02'), 'x349-k1')->>'id')::uuid);
select is((select status from public.customer_returns where id = (select id from k where name = 'r1')), 'needs_owner',
  'a seller''s return waits');
select is(public.exchange_needs((select id from k where name = 'r1')), '[{"method":"cash","amount":10.00}]'::jsonb,
  'the new sale must take 10 by cash');
select throws_ok($$select public.post_return_by_exchange((select id from k where name = 'r1'), pg_temp.num(pg_temp.s('01')), pg_temp.u('02'))$$,
  'ST181', null, 'the returned sale itself does not settle the exchange');

-- The customer takes v3 for 15 instead; the seller links the new sale.
select lives_ok($$select pg_temp.sell(pg_temp.s('02'), pg_temp.u('02'), 3, 1, 15, '{}')$$, 'the new sale of 15 by cash');
select is((public.post_return_by_exchange((select id from k where name = 'r1'), pg_temp.num(pg_temp.s('02')), pg_temp.u('02')))->>'status',
  'posted', 'the exchange posts the return with no owner');
select is((select exchange_sale_id from public.customer_returns where id = (select id from k where name = 'r1')), pg_temp.s('02'),
  'the return names the exchange sale');
select is(pg_temp.on_hand(1), 99.000, 'the returned unit is back on the shelf');
select is((select string_agg(method || ' ' || amount, ', ') from public.customer_return_refunds
           where return_id = (select id from k where name = 'r1')), 'cash 10.00', 'cash back equals cash the new sale took');
select throws_ok($$select public.post_return_by_exchange((select id from k where name = 'r1'), pg_temp.num(pg_temp.s('02')), pg_temp.u('02'))$$,
  'ST163', null, 'a posted return is not linked again');
select throws_ok($$update public.customer_returns set exchange_sale_id = null where id = (select id from k where name = 'r1')$$,
  'ST161', null, 'the link is never edited');
select throws_ok($$select public.void_counter_sale(pg_temp.s('02'), 'mistake', pg_temp.u('01'))$$,
  'ST169', null, 'a sale that settled an exchange is not voided');

-- A bigger return: 3 back for 30.
select lives_ok($$select pg_temp.sell(pg_temp.s('03'), pg_temp.u('02'), 1, 3, 10, '{}')$$, 'a seller sells 3 for 30');
insert into k values ('r2', (pg_temp.ret(pg_temp.s('03'), 3, pg_temp.u('02'), 'x349-k2')->>'id')::uuid);
select lives_ok($$select pg_temp.sell(pg_temp.s('04'), pg_temp.u('02'), 3, 1, 15, '{}')$$, 'a new sale of only 15');
select throws_ok($$select public.post_return_by_exchange((select id from k where name = 'r2'), pg_temp.num(pg_temp.s('04')), pg_temp.u('02'))$$,
  'ST182', null, 'a smaller new sale would give money out, so the owner decides');
select lives_ok($$select pg_temp.sell(pg_temp.s('05'), pg_temp.u('02'), 3, 2, 15, '{"payments":[{"method":"card","amount":30}]}')$$,
  'a new sale of 30 by card');
select throws_ok($$select public.post_return_by_exchange((select id from k where name = 'r2'), pg_temp.num(pg_temp.s('05')), pg_temp.u('02'))$$,
  'ST182', null, 'cash back against a card sale is money out');
select lives_ok($$select pg_temp.sell(pg_temp.s('06'), pg_temp.u('01'), 3, 2, 15, '{}')$$, 'the owner rings up 30 by cash');
select throws_ok($$select public.post_return_by_exchange((select id from k where name = 'r2'), pg_temp.num(pg_temp.s('06')), pg_temp.u('02'))$$,
  'ST181', null, 'a seller links only their own new sale');

select * from finish();
rollback;
