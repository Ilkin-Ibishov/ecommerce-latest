-- #407 PR 4 (docs/design-notes/bank-commission-407.md §4-5, §9, §11): till card terminal selection (BR-9, §11 dec. 1),
-- installment legs (BR-10, BR-1a), customer markup (BR-11), stored commission snapshots (BR-12), approval-time rate
-- refresh, AZN-only installment_quote (BR-13), counter_lookup installment_max_months, and receipt metadata.
-- Fixed UUID prefix 00000000-0000-4000-8000-0000000fe...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000fe0b2', 'pgtap-till-pc-b');
insert into public.payment_methods (store_id, code, label, active) values ('00000000-0000-4000-8000-0000000fe0b2', 'card', '{"az":"Kart","en":"Card","ru":"Карта"}'::jsonb, true);
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000fea01', 'tpc-owner-a@example.invalid'),
  ('00000000-0000-4000-8000-0000000fea02', 'tpc-seller-a@example.invalid'),
  ('00000000-0000-4000-8000-0000000fea03', 'tpc-owner-b@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null, full_name = 'Owner A' where id = '00000000-0000-4000-8000-0000000fea01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id), full_name = 'Aysel' where id = '00000000-0000-4000-8000-0000000fea02';
update public.users set role = 'admin', store_role_id = null, store_id = '00000000-0000-4000-8000-0000000fe0b2', full_name = 'Owner B' where id = '00000000-0000-4000-8000-0000000fea03';
set local session_replication_role = origin;

-- Products matching the design example: Ətir dəsti (189, limit 6), Şam (23, category limit 6), Hədiyyə qutusu (25, limit 0).
insert into public.categories (id, slug, installment_max_months) values ('00000000-0000-4000-8000-0000000fe401', 'tpc-dekor', 6);
insert into public.products (id, slug, price, installment_max_months) values
  ('00000000-0000-4000-8000-0000000fe101', 'tpc-perfume', 189.00, 6),
  ('00000000-0000-4000-8000-0000000fe102', 'tpc-candle', 23.00, null),
  ('00000000-0000-4000-8000-0000000fe103', 'tpc-giftbox', 25.00, 0);
insert into public.product_categories (product_id, category_id) values ('00000000-0000-4000-8000-0000000fe102', '00000000-0000-4000-8000-0000000fe401');
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-0000000fe201', '00000000-0000-4000-8000-0000000fe101', 'TPC-PERF', 189.00, true, false),
  ('00000000-0000-4000-8000-0000000fe202', '00000000-0000-4000-8000-0000000fe102', 'TPC-CANDLE', 23.00, true, false),
  ('00000000-0000-4000-8000-0000000fe203', '00000000-0000-4000-8000-0000000fe103', 'TPC-BOX', 25.00, true, false);
select public.set_opening_cost('00000000-0000-4000-8000-0000000fe201', 100, false);
select public.set_opening_cost('00000000-0000-4000-8000-0000000fe202', 10, false);
select public.set_opening_cost('00000000-0000-4000-8000-0000000fe203', 10, false);

-- 1: counter_lookup returns installment_max_months for each product.
select is(
  (public.counter_lookup(null, '00000000-0000-4000-8000-0000000fe102') -> 'items' -> 0 ->> 'installment_max_months')::int,
  6,
  'counter_lookup returns category-resolved installment_max_months'
);
select is(
  (public.counter_lookup(null, '00000000-0000-4000-8000-0000000fe103') -> 'items' -> 0 ->> 'installment_max_months')::int,
  0,
  'counter_lookup returns 0 for non-installment product'
);

-- Create POS terminals & BirKart installment plans (3, 6, 12 mo).
create temp table t_ch (k text primary key, id uuid not null);
insert into t_ch (k, id)
select 'pos_default', pc.id from public.payment_channels pc
where pc.store_id = public.default_store_id() and pc.kind = 'pos' limit 1;
select public.add_payment_channel_rate((select id from t_ch where k = 'pos_default'), 1.70, 0.00, '00000000-0000-4000-8000-0000000fea01');

insert into t_ch (k, id)
select 'pos2', ((public.create_payment_channels(
  '{"kind":"pos","label":"Kuryer terminalı","bank_name":"ABB","pct":2.00,"fixed_fee":0.10}'::jsonb,
  '00000000-0000-4000-8000-0000000fea01'
) -> 'channels' -> 0 ->> 'id')::uuid);

insert into t_ch (k, id)
select 'pos_inactive', ((public.create_payment_channels(
  '{"kind":"pos","label":"Old POS","bank_name":"Old","active":false}'::jsonb,
  '00000000-0000-4000-8000-0000000fea01'
) -> 'channels' -> 0 ->> 'id')::uuid);

create temp table t_plans as
select public.create_payment_channels(
  jsonb_build_object(
    'kind', 'installment', 'pos_channel_id', (select id from t_ch where k = 'pos_default'),
    'label', 'BirKart', 'bank_name', 'Kapital Bank',
    'plans', jsonb_build_array(
      jsonb_build_object('term_months', 6, 'pct', 6.50, 'fixed_fee', 0, 'markup_pct', 2.00),
      jsonb_build_object('term_months', 12, 'pct', 11.00, 'fixed_fee', 0, 'markup_pct', 0),
      jsonb_build_object('term_months', 3, 'pct', null, 'markup_pct', 0)
    )
  ),
  '00000000-0000-4000-8000-0000000fea01'
) as res;
insert into t_ch (k, id)
select 'bir6', (select res -> 'channels' -> 0 ->> 'id' from t_plans)::uuid
union all select 'bir12', (select res -> 'channels' -> 1 ->> 'id' from t_plans)::uuid
union all select 'bir3_norate', (select res -> 'channels' -> 2 ->> 'id' from t_plans)::uuid;

-- 3-5: installment_quote returns AZN markup only (never markup_pct / commission_pct).
select is(
  (public.installment_quote((select id from t_ch where k = 'bir6'), 235.00, '00000000-0000-4000-8000-0000000fea02') ->> 'markup_amount')::numeric,
  4.70::numeric,
  'installment_quote computes 2% markup on 235.00 = 4.70'
);
select ok(
  not (public.installment_quote((select id from t_ch where k = 'bir6'), 235.00, '00000000-0000-4000-8000-0000000fea02') ?| array['markup_pct', 'pct', 'fixed_fee']),
  'BR-13: installment_quote exposes no percentages or fixed fees'
);
select throws_ok(
  format($$select public.installment_quote(%L, 100, '00000000-0000-4000-8000-0000000fea02')$$, (select id from t_ch where k = 'bir3_norate')),
  'ST208', null, 'installment_quote rejects unrated installment plan'
);

-- 6-8: BR-9 card terminal required when > 1 rated POS; inactive rejected; explicit works.
select throws_ok(
  $$select public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe501','sold_at',now(),'payment_method','card',
    'total_amount',23,'displayed_total',23,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe202','quantity',1,'charged_unit_price',23,'net_line_total',23))
  ),'h-fe501','00000000-0000-4000-8000-0000000fea02')$$,
  'ST206', null, 'BR-9: card sale without channel_id fails with ST206 when 2 active rated POS terminals exist'
);
select throws_ok(
  format($$select public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe502','sold_at',now(),
    'payments',jsonb_build_array(jsonb_build_object('method','card','amount',23,'channel_id',%L)),
    'total_amount',23,'displayed_total',23,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe202','quantity',1,'charged_unit_price',23,'net_line_total',23))
  ),'h-fe502','00000000-0000-4000-8000-0000000fea02')$$, (select id from t_ch where k = 'pos_inactive')),
  'ST208', null, 'card sale rejects inactive POS terminal'
);
select lives_ok(
  format($$select public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe503','sold_at',now(),
    'payments',jsonb_build_array(jsonb_build_object('method','card','amount',100,'channel_id',%L)),
    'total_amount',100,'displayed_total',100,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe203','quantity',4,'charged_unit_price',25,'net_line_total',100))
  ),'h-fe503','00000000-0000-4000-8000-0000000fea02')$$, (select id from t_ch where k = 'pos2')),
  'card sale with explicit POS terminal posts cleanly'
);
select is(
  (select commission_est from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000fe503' and method = 'card'),
  2.10::numeric(12,2),
  'BR-12: card leg stores 100 * 2% + 0.10 fixed = 2.10'
);

-- 10-12: BR-10 installment validation (no channel -> ST206, unrated -> ST208, term > eligible -> ST207).
select throws_ok(
  $$select public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe504','sold_at',now(),
    'payments',jsonb_build_array(jsonb_build_object('method','installment','amount',189)),
    'total_amount',189,'displayed_total',189,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe201','quantity',1,'charged_unit_price',189,'net_line_total',189))
  ),'h-fe504','00000000-0000-4000-8000-0000000fea02')$$,
  'ST206', null, 'installment leg without channel_id raises ST206'
);
select throws_ok(
  format($$select public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe505','sold_at',now(),
    'payments',jsonb_build_array(jsonb_build_object('method','installment','amount',189,'channel_id',%L)),
    'total_amount',189,'displayed_total',189,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe201','quantity',1,'charged_unit_price',189,'net_line_total',189))
  ),'h-fe505','00000000-0000-4000-8000-0000000fea02')$$, (select id from t_ch where k = 'bir3_norate')),
  'ST208', null, 'installment leg rejects unrated plan'
);
select throws_ok(
  format($$select public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe506','sold_at',now(),
    'payments',jsonb_build_array(jsonb_build_object('method','installment','amount',189,'channel_id',%L)),
    'total_amount',189,'displayed_total',189,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe201','quantity',1,'charged_unit_price',189,'net_line_total',189))
  ),'h-fe506','00000000-0000-4000-8000-0000000fea02')$$, (select id from t_ch where k = 'bir12')),
  'ST207', null, 'BR-10: 12-month plan rejected when line limit is 6 months'
);
select throws_ok(
  format($$select public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe507','sold_at',now(),
    'payments',jsonb_build_array(jsonb_build_object('method','installment','amount',260,'channel_id',%L)),
    'total_amount',260,'displayed_total',260,
    'lines',jsonb_build_array(
      jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe201','quantity',1,'charged_unit_price',189,'net_line_total',189),
      jsonb_build_object('line_no',2,'variant_id','00000000-0000-4000-8000-0000000fe202','quantity',2,'charged_unit_price',23,'net_line_total',46),
      jsonb_build_object('line_no',3,'variant_id','00000000-0000-4000-8000-0000000fe203','quantity',1,'charged_unit_price',25,'net_line_total',25)
    )
  ),'h-fe507','00000000-0000-4000-8000-0000000fea02')$$, (select id from t_ch where k = 'bir6')),
  'ST207', null, 'BR-10: installment 260 rejected when eligible lines sum to 235'
);

-- 14-19: Design receipt exact numbers: 189 + 46 (BirKart 6m, 2% markup = 4.70 -> 239.70) + 25 cash = 264.70; comm = 15.58.
create temp table t_sale as
select public.post_counter_sale(jsonb_build_object(
  'id','00000000-0000-4000-8000-0000000fe508','sold_at',now(),
  'payments',jsonb_build_array(
    jsonb_build_object('method','installment','amount',235,'channel_id',(select id from t_ch where k = 'bir6')),
    jsonb_build_object('method','cash','amount',25)
  ),
  'total_amount',260,'displayed_total',264.70,
  'lines',jsonb_build_array(
    jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe201','quantity',1,'charged_unit_price',189,'net_line_total',189),
    jsonb_build_object('line_no',2,'variant_id','00000000-0000-4000-8000-0000000fe202','quantity',2,'charged_unit_price',23,'net_line_total',46),
    jsonb_build_object('line_no',3,'variant_id','00000000-0000-4000-8000-0000000fe203','quantity',1,'charged_unit_price',25,'net_line_total',25)
  )
),'h-fe508','00000000-0000-4000-8000-0000000fea02') as res;

select is(((select res ->> 'total_amount' from t_sale))::numeric, 264.70::numeric, 'BR-11: total_amount includes 4.70 markup (264.70)');
select is(((select res ->> 'total_mismatch' from t_sale))::boolean, false, 'total_mismatch is false when displayed_total includes markup');
select is(
  (select amount from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000fe508' and method = 'installment'),
  239.70::numeric(12,2),
  'installment payment stores principal + markup = 239.70'
);
select is(
  (select markup_amount from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000fe508' and method = 'installment'),
  4.70::numeric(12,2),
  'installment payment stores markup_amount = 4.70'
);
select is(
  (select commission_est from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000fe508' and method = 'installment'),
  15.58::numeric(12,2),
  'BR-12: commission_est = round(239.70 * 6.50 / 100, 2) = 15.58'
);
select ok(
  not exists (
    select 1 from jsonb_array_elements((select res -> 'payments' from t_sale)) p
    where p ?| array['commission_pct', 'commission_fixed', 'commission_est']
  ),
  'BR-13: counter_sale_json omits commission fields'
);

-- 20-21: Changing rate does not rewrite stored estimate; seller held sale re-reads rate at approval posting.
select public.add_payment_channel_rate((select id from t_ch where k = 'bir6'), 8.00, 0, '00000000-0000-4000-8000-0000000fea01');
select is(
  (select commission_est from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000fe508' and method = 'installment'),
  15.58::numeric(12,2),
  'BR-12: rate change does not rewrite posted sale commission_est'
);

-- Create a sale held for owner approval (below cost: price 5 < cost 10), then change rate before approving.
select public.post_counter_sale(jsonb_build_object(
  'id','00000000-0000-4000-8000-0000000fe509','sold_at',now(),
  'payments',jsonb_build_array(jsonb_build_object('method','card','amount',5,'channel_id',(select id from t_ch where k = 'pos2'))),
  'total_amount',5,'displayed_total',5,
  'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe203','quantity',1,'charged_unit_price',5,'net_line_total',5))
),'h-fe509','00000000-0000-4000-8000-0000000fea02');
select public.add_payment_channel_rate((select id from t_ch where k = 'pos2'), 4.00, 0.00, '00000000-0000-4000-8000-0000000fea01');
select public.post_pending_counter_sale('00000000-0000-4000-8000-0000000fe509', '00000000-0000-4000-8000-0000000fea01');
select is(
  (select commission_est from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000fe509' and method = 'card'),
  0.20::numeric(12,2),
  'post_pending_counter_sale refreshes commission snapshot at approval (5 * 4% = 0.20)'
);

-- Immutability guard: even with GUC set, amount/method/channel_id edits on a needs_owner sale and any update on a posted sale fail.
select throws_ok(
  $$update public.counter_sale_payments set amount = 999 where sale_id = '00000000-0000-4000-8000-0000000fe508' and method = 'installment'$$,
  '2BP01', null, 'counter_sale_payments rejects UPDATE on posted sale without GUC'
);
select set_config('satio.refresh_pending_commission', '00000000-0000-4000-8000-0000000fe508', true);
select throws_ok(
  $$update public.counter_sale_payments set commission_est = 0 where sale_id = '00000000-0000-4000-8000-0000000fe508' and method = 'installment'$$,
  '2BP01', null, 'counter_sale_payments rejects commission UPDATE on posted sale even with GUC'
);
select set_config('satio.refresh_pending_commission', '', true);
select throws_ok(
  $$delete from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000fe508' and method = 'installment'$$,
  '2BP01', null, 'counter_sale_payments rejects DELETE'
);

-- below_cost uses goods total (99 < cost 100), not total with markup (100.98 > 100).
select is(
  (public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe510','sold_at',now(),
    'payments',jsonb_build_array(jsonb_build_object('method','installment','amount',99,'channel_id',(select id from t_ch where k = 'bir6'))),
    'total_amount',99,'displayed_total',100.98,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe201','quantity',1,'charged_unit_price',99,'net_line_total',99))
  ),'h-fe510','00000000-0000-4000-8000-0000000fea02') ->> 'status'),
  'needs_owner',
  'below_cost compares goods total (99) against cost (100), not markup-inclusive total (100.98)'
);

-- Zero-amount free card sale records commission_est = 0 (never charges fixed_fee on 0.00).
insert into public.counter_settings (store_id, allow_zero_price_sale)
values (public.default_store_id(), true)
on conflict (store_id) do update set allow_zero_price_sale = true;
select is(
  (public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe511','sold_at',now(),'note','promo gift',
    'payments',jsonb_build_array(jsonb_build_object('method','card','amount',0,'channel_id',(select id from t_ch where k = 'pos2'))),
    'total_amount',0,'displayed_total',0,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe203','quantity',1,'charged_unit_price',0,'net_line_total',0))
  ),'h-fe511','00000000-0000-4000-8000-0000000fea01') -> 'payments' -> 0 ->> 'amount')::numeric,
  0.00::numeric,
  '0.00 free card sale posts with 0.00 amount'
);
select is(
  (select commission_est from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000fe511' and method = 'card'),
  0.00::numeric(12,2),
  '0.00 free card sale stores commission_est = 0.00 (no fixed_fee charged)'
);

-- 22-24: Cross-store & §11 decision 1 (sole unrated POS auto-selected with NULL commission_est).
select set_config('request.headers', '{"x-store-id":"00000000-0000-4000-8000-0000000fe0b2"}', true);
insert into public.products (id, store_id, slug, price) values ('00000000-0000-4000-8000-0000000fe901', '00000000-0000-4000-8000-0000000fe0b2', 'tpc-b-prod', 50);
insert into public.product_variants (id, store_id, product_id, sku, price, is_default, track_stock) values ('00000000-0000-4000-8000-0000000fe902', '00000000-0000-4000-8000-0000000fe0b2', '00000000-0000-4000-8000-0000000fe901', 'TPC-B-1', 50, true, false);
select public.create_payment_channels('{"kind":"pos","label":"Only B","bank_name":"Bank B"}'::jsonb, '00000000-0000-4000-8000-0000000fea03');
select throws_ok(
  format($$select public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe910','sold_at',now(),
    'payments',jsonb_build_array(jsonb_build_object('method','card','amount',50,'channel_id',%L)),
    'total_amount',50,'displayed_total',50,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe902','quantity',1,'charged_unit_price',50,'net_line_total',50))
  ),'h-fe910','00000000-0000-4000-8000-0000000fea03')$$, (select id from t_ch where k = 'pos2')),
  'ST208', null, 'cross-store card channel rejected'
);
select lives_ok(
  $$select public.post_counter_sale(jsonb_build_object(
    'id','00000000-0000-4000-8000-0000000fe911','sold_at',now(),'payment_method','card',
    'total_amount',50,'displayed_total',50,
    'lines',jsonb_build_array(jsonb_build_object('line_no',1,'variant_id','00000000-0000-4000-8000-0000000fe902','quantity',1,'charged_unit_price',50,'net_line_total',50))
  ),'h-fe911','00000000-0000-4000-8000-0000000fea03')$$,
  '§11 decision 1: store sole active unrated POS terminal still takes card sales'
);
select is(
  (select commission_est from public.counter_sale_payments where sale_id = '00000000-0000-4000-8000-0000000fe911' and method = 'card'),
  null::numeric(12,2),
  '§11 decision 1: unrated sole POS stores NULL commission_est'
);

select * from finish();
rollback;
