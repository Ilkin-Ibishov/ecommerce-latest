-- #407 PR 2 (docs/design-notes/bank-commission-407.md §3-5, §8-9, §11): schema, constraints, limit resolution,
-- stored estimates in bank_money_items / bank_expected / money_summary, backfill and RLS for payment_channels &
-- payment_channel_rates. Fixed UUID prefix 00000000-0000-4000-8000-0000000fc...; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000fc0b2', 'pgtap-pc-b');
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000fca01', 'pc-owner-a@example.invalid'),
  ('00000000-0000-4000-8000-0000000fca02', 'pc-seller-a@example.invalid'),
  ('00000000-0000-4000-8000-0000000fca03', 'pc-owner-b@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-0000000fca01';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id = '00000000-0000-4000-8000-0000000fca02';
update public.users set role = 'admin', store_role_id = null, store_id = '00000000-0000-4000-8000-0000000fc0b2'
  where id = '00000000-0000-4000-8000-0000000fca03';
set local session_replication_role = origin;

-- 1-3: Backfill checks on the default store.
select ok(
  exists (select 1 from public.payment_methods where store_id = public.default_store_id() and code = 'installment' and active),
  'backfill: default store has active installment payment_method'
);
select ok(
  exists (select 1 from public.payment_channels where store_id = public.default_store_id() and kind = 'pos' and label = 'Kart terminalı' and active),
  'backfill: default store has active Kart terminalı POS channel'
);
select is(
  (select r.pct from public.payment_channels pc
   cross join lateral public.payment_channel_rate(pc.id) r
   where pc.store_id = public.default_store_id() and pc.kind = 'pos' and pc.label = 'Kart terminalı'
   limit 1),
  0.00::numeric(5,2),
  'backfill: default store terminal starts at 0.00% when bank_settings was absent'
);

-- Create channels for tests in Store A and Store B.
insert into public.payment_channels (id, store_id, kind, label, bank_name, active, created_by) values
  ('00000000-0000-4000-8000-0000000fc101', public.default_store_id(), 'pos', 'Kapital POS', 'Kapital Bank', true, '00000000-0000-4000-8000-0000000fca01'),
  ('00000000-0000-4000-8000-0000000fc102', public.default_store_id(), 'pos', 'ABB POS', 'ABB', true, '00000000-0000-4000-8000-0000000fca01'),
  ('00000000-0000-4000-8000-0000000fc103', public.default_store_id(), 'pos', 'Inactive POS', 'Other', false, '00000000-0000-4000-8000-0000000fca01'),
  ('00000000-0000-4000-8000-0000000fc201', '00000000-0000-4000-8000-0000000fc0b2', 'pos', 'Store B POS', 'Bank B', true, '00000000-0000-4000-8000-0000000fca03');

insert into public.payment_channels (id, store_id, kind, label, bank_name, term_months, pos_channel_id, markup_pct, active, created_by) values
  ('00000000-0000-4000-8000-0000000fc111', public.default_store_id(), 'installment', 'BirKart', 'Kapital Bank', 6,
    '00000000-0000-4000-8000-0000000fc101', 5.00, true, '00000000-0000-4000-8000-0000000fca01');

-- 4: No rate row returns 0 rows (NULL into variables).
select is(
  (select count(*) from public.payment_channel_rate('00000000-0000-4000-8000-0000000fc102')),
  0::bigint,
  'payment_channel_rate returns 0 rows when no rate is set'
);

-- 5-13: Rate caps, channel link rules, append-only, latest rate lookup.
select throws_ok(
  $$insert into public.payment_channel_rates (store_id, channel_id, pct, fixed_fee, created_by)
    values (public.default_store_id(), '00000000-0000-4000-8000-0000000fc101', 10.01, 0, '00000000-0000-4000-8000-0000000fca01')$$,
  'ST177', null, 'POS rate > 10% rejected'
);
select lives_ok(
  $$insert into public.payment_channel_rates (id, store_id, channel_id, pct, fixed_fee, created_by, created_at)
    values ('00000000-0000-4000-8000-0000000fc301', public.default_store_id(), '00000000-0000-4000-8000-0000000fc101', 10.00, 0, '00000000-0000-4000-8000-0000000fca01', now() - interval '2 minutes')$$,
  'POS rate 10.00% allowed'
);
select throws_ok(
  $$insert into public.payment_channel_rates (store_id, channel_id, pct, fixed_fee, created_by)
    values (public.default_store_id(), '00000000-0000-4000-8000-0000000fc111', 30.01, 0, '00000000-0000-4000-8000-0000000fca01')$$,
  '23514', null, 'installment rate > 30% rejected'
);
select throws_ok(
  $$insert into public.payment_channels (store_id, kind, label, bank_name, term_months, pos_channel_id, active)
    values (public.default_store_id(), 'installment', 'BadLink', 'X', 3, '00000000-0000-4000-8000-0000000fc111', true)$$,
  'ST208', null, 'installment plan cannot link to another installment plan'
);
select throws_ok(
  $$insert into public.payment_channels (store_id, kind, label, bank_name, term_months, pos_channel_id, active)
    values (public.default_store_id(), 'installment', 'InactiveLink', 'X', 3, '00000000-0000-4000-8000-0000000fc103', true)$$,
  'ST208', null, 'installment plan cannot activate when linked POS terminal is inactive'
);

insert into public.payment_channels (id, store_id, kind, label, bank_name, term_months, pos_channel_id, active)
values ('00000000-0000-4000-8000-0000000fc112', public.default_store_id(), 'installment', 'TamKart', 'ABB', 3,
  '00000000-0000-4000-8000-0000000fc102', true);
update public.payment_channels set active = false where id = '00000000-0000-4000-8000-0000000fc102';
select is(
  (select active from public.payment_channels where id = '00000000-0000-4000-8000-0000000fc112'),
  false,
  'deactivating POS terminal deactivates its linked installment plans'
);

select throws_ok(
  $$update public.payment_channel_rates set pct = 1 where id = '00000000-0000-4000-8000-0000000fc301'$$,
  'ST179', null, 'payment_channel_rates rejects UPDATE'
);
select throws_ok(
  $$delete from public.payment_channel_rates where id = '00000000-0000-4000-8000-0000000fc301'$$,
  'ST179', null, 'payment_channel_rates rejects DELETE'
);

insert into public.payment_channel_rates (id, store_id, channel_id, pct, fixed_fee, created_by, created_at)
values ('00000000-0000-4000-8000-0000000fc302', public.default_store_id(), '00000000-0000-4000-8000-0000000fc101', 2.00, 0.50, '00000000-0000-4000-8000-0000000fca01', now());
insert into public.payment_channel_rates (id, store_id, channel_id, pct, fixed_fee, created_by, created_at)
values ('00000000-0000-4000-8000-0000000fc303', '00000000-0000-4000-8000-0000000fc0b2', '00000000-0000-4000-8000-0000000fc201', 3.00, 0.00, '00000000-0000-4000-8000-0000000fca03', now());
select results_eq(
  $$select pct, fixed_fee from public.payment_channel_rate('00000000-0000-4000-8000-0000000fc101')$$,
  $$values (2.00::numeric(5,2), 0.50::numeric(12,2))$$,
  'payment_channel_rate returns newest pct and fixed_fee'
);

-- 14-17: Installment limit resolution (product -> min category -> store default).
insert into public.bank_settings (store_id, commission_pct, installment_default_months, updated_by)
values (public.default_store_id(), 1.50, 12, '00000000-0000-4000-8000-0000000fca01')
on conflict (store_id) do update set installment_default_months = 12, commission_pct = 1.50;

insert into public.categories (id, slug, installment_max_months) values
  ('00000000-0000-4000-8000-0000000fc401', 'pc-cat-6', 6),
  ('00000000-0000-4000-8000-0000000fc402', 'pc-cat-12', 12);
insert into public.products (id, slug, price, installment_max_months) values
  ('00000000-0000-4000-8000-0000000fc410', 'pc-prod-limit', 100, null);
insert into public.product_variants (id, product_id, sku, price, is_default) values
  ('00000000-0000-4000-8000-0000000fc411', '00000000-0000-4000-8000-0000000fc410', 'PC-LIM-1', 100, true);

select is(public.installment_limit_months('00000000-0000-4000-8000-0000000fc411'), 12,
  'limit falls back to store default when product and categories are null');

insert into public.product_categories (product_id, category_id) values
  ('00000000-0000-4000-8000-0000000fc410', '00000000-0000-4000-8000-0000000fc401');
select is(public.installment_limit_months('00000000-0000-4000-8000-0000000fc411'), 6,
  'category limit applies when product limit is null');

update public.products set installment_max_months = 18 where id = '00000000-0000-4000-8000-0000000fc410';
select is(public.installment_limit_months('00000000-0000-4000-8000-0000000fc411'), 18,
  'product limit overrides category limit');

update public.products set installment_max_months = 0 where id = '00000000-0000-4000-8000-0000000fc410';
select is(public.installment_limit_months('00000000-0000-4000-8000-0000000fc411'), 0,
  'product limit 0 (never) overrides category limit');

-- 18-26: Stored estimates in money_summary and bank_expected + refunds + no-rate channel.
select public.set_opening_cost('00000000-0000-4000-8000-0000000fc411', 50, false);
select lives_ok($$select public.start_bank(0, '00000000-0000-4000-8000-0000000fca01')$$, 'start bank for test');

insert into public.counter_sales (id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total, cashier_id, posted_by, status)
values ('00000000-0000-4000-8000-0000000fc501', 'h-fc501', now(), now(), 'split', 100.00, 100.00,
  '00000000-0000-4000-8000-0000000fca01', '00000000-0000-4000-8000-0000000fca01', 'posted');
insert into public.counter_sale_lines (sale_id, line_no, variant_id, quantity, list_unit_price, charged_unit_price, net_line_total)
values ('00000000-0000-4000-8000-0000000fc501', 1, '00000000-0000-4000-8000-0000000fc411', 1, 100.00, 100.00, 100.00);
insert into public.counter_sale_payments (sale_id, method, amount)
values ('00000000-0000-4000-8000-0000000fc501', 'cash', 60.00);
insert into public.counter_sale_payments (sale_id, method, amount, channel_id, commission_pct, commission_fixed, commission_est)
values ('00000000-0000-4000-8000-0000000fc501', 'card', 40.00, '00000000-0000-4000-8000-0000000fc101', 2.00, 0.00, 0.80);

-- Re-verify check constraints on counter_sale_payments (after successful sale setup).
select throws_ok(
  $$insert into public.counter_sale_payments (sale_id, method, amount, channel_id)
    values ('00000000-0000-4000-8000-0000000fc501', 'card_to_card', 1.00, '00000000-0000-4000-8000-0000000fc101')$$,
  '23514', null, 'non-card method rejects channel_id'
);
select throws_ok(
  $$insert into public.counter_sale_payments (sale_id, method, amount, channel_id, markup_amount)
    values ('00000000-0000-4000-8000-0000000fc501', 'bank_transfer', 1.00, null, 2.00)$$,
  '23514', null, 'non-installment method rejects markup_amount > 0'
);

-- Wait: bank_settings.commission_pct is 1.50, rate is 2.00 -> money_summary reads stored 0.80.
select is(
  (public.money_summary(public.money_day(now()), public.money_day(now()), '00000000-0000-4000-8000-0000000fca01') ->> 'commission_estimated')::numeric,
  0.80,
  '60 cash + 40 card at 2% estimates 0.80'
);

-- Change both payment_channel_rates and bank_settings.commission_pct to 5%: stored 0.80 must not change!
insert into public.payment_channel_rates (store_id, channel_id, pct, fixed_fee, created_by)
values (public.default_store_id(), '00000000-0000-4000-8000-0000000fc101', 5.00, 0.00, '00000000-0000-4000-8000-0000000fca01');
select public.set_bank_commission(5.00, '00000000-0000-4000-8000-0000000fca01');

select is(
  (public.money_summary(public.money_day(now()), public.money_day(now()), '00000000-0000-4000-8000-0000000fca01') ->> 'commission_estimated')::numeric,
  0.80,
  'rate change does not rewrite past estimate in money_summary'
);
select is(
  (public.bank_state('00000000-0000-4000-8000-0000000fca01') -> 'card_days' -> 0 ->> 'estimated_commission')::numeric,
  0.80,
  'rate change does not rewrite past estimate in bank_expected'
);

-- Fixed fee included once per leg (40 at 2% + 0.50 = 1.30 -> total 2.10).
insert into public.counter_sales (id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total, cashier_id, posted_by, status)
values ('00000000-0000-4000-8000-0000000fc502', 'h-fc502', now(), now(), 'card', 40.00, 40.00,
  '00000000-0000-4000-8000-0000000fca01', '00000000-0000-4000-8000-0000000fca01', 'posted');
insert into public.counter_sale_lines (sale_id, line_no, variant_id, quantity, list_unit_price, charged_unit_price, net_line_total)
values ('00000000-0000-4000-8000-0000000fc502', 1, '00000000-0000-4000-8000-0000000fc411', 1, 40.00, 40.00, 40.00);
insert into public.counter_sale_payments (sale_id, method, amount, channel_id, commission_pct, commission_fixed, commission_est)
values ('00000000-0000-4000-8000-0000000fc502', 'card', 40.00, '00000000-0000-4000-8000-0000000fc101', 2.00, 0.50, 1.30);

select is(
  (public.money_summary(public.money_day(now()), public.money_day(now()), '00000000-0000-4000-8000-0000000fca01') ->> 'commission_estimated')::numeric,
  2.10,
  'fixed fee is included once per leg in stored commission_est'
);

-- Channel with no rate set (commission_est NULL, yesterday): money_summary adds 0 (not 5% fallback) and bank_expected shows NULL.
insert into public.counter_sales (id, payload_hash, sold_at, posting_date, payment_method, total_amount, displayed_total, cashier_id, posted_by, status)
values ('00000000-0000-4000-8000-0000000fc503', 'h-fc503', now() - interval '1 day', now(), 'card', 50.00, 50.00,
  '00000000-0000-4000-8000-0000000fca01', '00000000-0000-4000-8000-0000000fca01', 'posted');
insert into public.counter_sale_lines (sale_id, line_no, variant_id, quantity, list_unit_price, charged_unit_price, net_line_total)
values ('00000000-0000-4000-8000-0000000fc503', 1, '00000000-0000-4000-8000-0000000fc411', 1, 50.00, 50.00, 50.00);
insert into public.counter_sale_payments (sale_id, method, amount, channel_id)
values ('00000000-0000-4000-8000-0000000fc503', 'card', 50.00, '00000000-0000-4000-8000-0000000fc102');

select is(
  (public.money_summary(public.money_day(now() - interval '1 day'), public.money_day(now()), '00000000-0000-4000-8000-0000000fca01') ->> 'commission_estimated')::numeric,
  2.10,
  'channel with no rate set adds 0 (not bank_settings fallback) in money_summary'
);
select is(
  (public.bank_state('00000000-0000-4000-8000-0000000fca01') -> 'card_days' -> 1 ->> 'estimated_commission'),
  null,
  'bank_expected keeps estimated_commission NULL when channel has no rate set'
);

-- Same-day refund on the no-rate channel must not turn NULL into 0.00.
insert into public.customer_returns (id, source, sale_id, return_number, status, refund_total, request_key, payload_hash, created_by, posted_at)
values ('00000000-0000-4000-8000-0000000fc605', 'counter_sale', '00000000-0000-4000-8000-0000000fc503', 9003, 'posted', 10.00, 'rk-fc605', 'ph-fc605',
  '00000000-0000-4000-8000-0000000fca01', now() - interval '1 day');
insert into public.customer_return_lines (return_id, line_no, variant_id, quantity, reason, refund_amount)
values ('00000000-0000-4000-8000-0000000fc605', 1, '00000000-0000-4000-8000-0000000fc411', 1, 'change_of_mind', 10.00);
insert into public.customer_return_refunds (id, return_id, method, amount, channel_id, commission_reversed)
values ('00000000-0000-4000-8000-0000000fc606', '00000000-0000-4000-8000-0000000fc605', 'card', 10.00,
  '00000000-0000-4000-8000-0000000fc102', 0.00);

select is(
  (public.bank_state('00000000-0000-4000-8000-0000000fca01') -> 'card_days' -> 1 ->> 'estimated_commission'),
  null,
  'bank_expected keeps estimated_commission NULL when no-rate channel has a same-day refund'
);

-- Refund reversal: commission_reversed = 0 keeps 2.10; commission_reversed = 0.80 reduces to 1.30.
insert into public.customer_returns (id, source, sale_id, return_number, status, refund_total, request_key, payload_hash, created_by, posted_at)
values ('00000000-0000-4000-8000-0000000fc601', 'counter_sale', '00000000-0000-4000-8000-0000000fc501', 9001, 'posted', 40.00, 'rk-fc601', 'ph-fc601',
  '00000000-0000-4000-8000-0000000fca01', now());
insert into public.customer_return_lines (return_id, line_no, variant_id, quantity, reason, refund_amount)
values ('00000000-0000-4000-8000-0000000fc601', 1, '00000000-0000-4000-8000-0000000fc411', 1, 'change_of_mind', 40.00);
insert into public.customer_return_refunds (id, return_id, method, amount, channel_id, commission_reversed)
values ('00000000-0000-4000-8000-0000000fc602', '00000000-0000-4000-8000-0000000fc601', 'card', 40.00,
  '00000000-0000-4000-8000-0000000fc101', 0.00);

select is(
  (public.money_summary(public.money_day(now()), public.money_day(now()), '00000000-0000-4000-8000-0000000fca01') ->> 'commission_estimated')::numeric,
  2.10,
  'refund without commission reversal keeps original commission cost'
);

insert into public.customer_returns (id, source, sale_id, return_number, status, refund_total, request_key, payload_hash, created_by, posted_at)
values ('00000000-0000-4000-8000-0000000fc603', 'counter_sale', '00000000-0000-4000-8000-0000000fc502', 9002, 'posted', 40.00, 'rk-fc603', 'ph-fc603',
  '00000000-0000-4000-8000-0000000fca01', now());
insert into public.customer_return_lines (return_id, line_no, variant_id, quantity, reason, refund_amount)
values ('00000000-0000-4000-8000-0000000fc603', 1, '00000000-0000-4000-8000-0000000fc411', 1, 'change_of_mind', 40.00);
insert into public.customer_return_refunds (id, return_id, method, amount, channel_id, commission_reversed)
values ('00000000-0000-4000-8000-0000000fc604', '00000000-0000-4000-8000-0000000fc603', 'card', 40.00,
  '00000000-0000-4000-8000-0000000fc101', 0.80);

select is(
  (public.money_summary(public.money_day(now()), public.money_day(now()), '00000000-0000-4000-8000-0000000fca01') ->> 'commission_estimated')::numeric,
  1.30,
  'refund with commission_reversed lowers estimated commission'
);

-- 27-33: RLS cross-store isolation & seller hidden rates/markup.
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000fca01"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000fc0b2"}';
select is(
  (select count(*) from public.payment_channels where id = '00000000-0000-4000-8000-0000000fc201'),
  0::bigint,
  'RLS: owner A cannot read Store B payment_channels even with Store B header'
);
select is(
  (select count(*) from public.payment_channel_rates where id = '00000000-0000-4000-8000-0000000fc303'),
  0::bigint,
  'RLS: owner A cannot read Store B payment_channel_rates even with Store B header'
);

set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000fca02"}';
set local request.headers = '{}';
select is(
  (select count(*) from public.payment_channels),
  0::bigint,
  'RLS: seller reads 0 rows from payment_channels (markup_pct hidden)'
);
select is(
  (select count(*) from public.payment_channel_rates),
  0::bigint,
  'RLS: seller reads 0 rows from payment_channel_rates (pct and fixed_fee hidden)'
);
select throws_ok(
  $$insert into public.payment_channels (store_id, kind, label, bank_name) values (public.default_store_id(), 'pos', 'Hack', 'Hack')$$,
  '42501', null, 'RLS: seller cannot insert into payment_channels'
);

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok(
  $$select * from public.payment_channel_rate('00000000-0000-4000-8000-0000000fc101')$$,
  '42501', null, 'anon cannot execute payment_channel_rate'
);
select throws_ok(
  $$select public.installment_limit_months('00000000-0000-4000-8000-0000000fc411')$$,
  '42501', null, 'anon cannot execute installment_limit_months'
);

reset role;
select * from finish();
rollback;
