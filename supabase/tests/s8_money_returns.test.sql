-- S8 money page with S11 returns (rules §6): card refunds leave the bank's card money, returns lower revenue, cost
-- comes back only for change-of-mind units, and refunds are listed by method. Ids use the prefix
-- 00000000-0000-4000-8000-0000000fb. Every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000fba01', 's8r-owner@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000fba01';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-0000000fbb00', 'pgtap-s8-returns', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-0000000fbb01', '00000000-0000-4000-8000-0000000fbb00', 'S8R-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-0000000fbb01', 5, false);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-0000000fbb01', 20, 'manual_adjustment');

create function pg_temp.owner() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000fba01'::uuid $$;
create function pg_temp.sale() returns uuid language sql as $$ select '00000000-0000-4000-8000-0000000fbd01'::uuid $$;
create function pg_temp.today() returns date language sql as $$ select public.money_day(now()) $$;
create function pg_temp.ret(p_reason text, p_key text) returns jsonb language sql as $$
  select public.create_customer_return(jsonb_build_object('source', 'counter_sale', 'sale_id', pg_temp.sale(),
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'quantity', 1, 'reason', p_reason))),
    p_key, 'h-' || p_key, pg_temp.owner()) $$;
create function pg_temp.summary() returns jsonb language sql as $$
  select public.money_summary(pg_temp.today(), pg_temp.today(), pg_temp.owner()) $$;

-- A till sale of 2 x 10 paid 10 by card and 10 by kartdan karta.
select public.post_counter_sale(jsonb_build_object(
  'id', pg_temp.sale(), 'sold_at', now(), 'payment_method', 'card', 'note', null,
  'displayed_total', 20, 'bundle_discount', 0, 'owner_discount', 0, 'total_amount', 20,
  'payments', '[{"method":"card","amount":10},{"method":"card_to_card","amount":10}]'::jsonb,
  'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'variant_id', '00000000-0000-4000-8000-0000000fbb01',
    'quantity', 2, 'charged_unit_price', 10, 'bundle_id', null, 'net_line_total', 20))),
  'h-s8r-sale', pg_temp.owner());
select is((public.bank_totals(public.default_store_id()) ->> 'card_to_card')::numeric, 10.00,
  'the kartdan karta leg is in the bank');

-- One unit back as change of mind (card first), one as faulty (then kartdan karta).
select is(pg_temp.ret('change_of_mind', 's8r-r1') ->> 'status', 'posted', 'a change-of-mind return posts');
select is(pg_temp.ret('faulty', 's8r-r2') ->> 'status', 'posted', 'a faulty return posts');

select is((select sum(i.amount) from public.bank_money_items(public.default_store_id()) i where i.source = 'return_refund'),
  -20.00, 'card and kartdan karta refunds are money out of the bank');
select is((public.bank_totals(public.default_store_id()) ->> 'card_to_card')::numeric, 0.00,
  'a kartdan karta refund leaves the bank at once');
select is((select sum(i.amount) from public.bank_money_items(public.default_store_id()) i
  where i.method = 'card' and i.business_date = pg_temp.today()), 0.00,
  'the card refund nets off the day''s card money on its way to the bank');

select is(pg_temp.summary() -> 'returns',
  jsonb_build_object('returns', 2, 'goods', 20.00, 'delivery_fees', 0, 'cogs_back', 5.00),
  'the summary counts both returns; only the change-of-mind unit gives its cost back');
select is(pg_temp.summary() -> 'refunds', '{"card": 10.00, "card_to_card": 10.00}'::jsonb,
  'refunds are listed by method');
select is((pg_temp.summary() ->> 'revenue')::numeric || ' ' || (pg_temp.summary() ->> 'cogs')::numeric, '0.00 5.00',
  'returns lower revenue to 0; the faulty unit''s cost stays as a cost');

select * from finish();
rollback;
