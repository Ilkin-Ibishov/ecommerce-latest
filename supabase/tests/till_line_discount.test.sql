-- A till sale line's own discount (rules §5): the amount is worked out in the database, counted in the 0.00 guard and in
-- the seller's limit, and refused when it is not a usable discount or sits on a gift box. What happens to the sale
-- afterwards is in till_line_discount_flows.test.sql. Ids use the prefix 00000000-0000-4000-8000-0000000960..;
-- every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000096a001', 'line-discount-owner@example.invalid'),
  ('00000000-0000-4000-8000-00000096a002', 'line-discount-seller@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-00000096a001';
update public.users set role = 'staff', store_role_id = public.ensure_default_store_role(store_id)
  where id = '00000000-0000-4000-8000-00000096a002';
set local session_replication_role = origin;

-- v1 vase (list 100, cost 60), v2 candle (list 10, cost 8), v3 a gift box. The seller limit is the default 10%.
insert into public.products (id, slug, price, kind) values
  ('00000000-0000-4000-8000-00000096b000', 'pgtap-line-discount', 10, 'single'),
  ('00000000-0000-4000-8000-00000096b009', 'pgtap-line-discount-box', 50, 'bundle');
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-00000096b001', '00000000-0000-4000-8000-00000096b000', 'LD-VASE', 100, true, true),
  ('00000000-0000-4000-8000-00000096b002', '00000000-0000-4000-8000-00000096b000', 'LD-CANDLE', 10, false, true),
  ('00000000-0000-4000-8000-00000096b003', '00000000-0000-4000-8000-00000096b009', 'LD-BOX', 50, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-00000096b001', 60, false);
select public.set_opening_cost('00000000-0000-4000-8000-00000096b002', 8, false);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-00000096b001', 100, 'manual_adjustment'),
  ('00000000-0000-4000-8000-00000096b002', 500, 'manual_adjustment');

create function pg_temp.s(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000096d' || lpad(n::text, 3, '0'))::uuid $$;
-- A cash sale by the owner (1) or the seller (2). p_lines: [{"v": variant, "q": qty, "p": price, "t": discount type,
-- "d": discount value, "n": net line total, "x": a line_discount the caller made up}]; the total is the sum of "n".
create function pg_temp.sell(p_n int, p_user int, p_lines jsonb, p_sale_discount numeric default 0, p_note text default null)
returns text language sql as $$
  select public.post_counter_sale(jsonb_build_object(
    'id', pg_temp.s(p_n), 'sold_at', now(), 'payment_method', 'cash', 'note', p_note, 'bundle_discount', 0,
    'owner_discount', p_sale_discount,
    'displayed_total', (select sum((l->>'n')::numeric) from jsonb_array_elements(p_lines) l),
    'total_amount', (select sum((l->>'n')::numeric) from jsonb_array_elements(p_lines) l),
    'lines', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('line_no', o,
        'variant_id', '00000000-0000-4000-8000-00000096b00' || (l->>'v'), 'quantity', l->'q',
        'charged_unit_price', l->'p', 'net_line_total', l->'n', 'discount_type', l->'t', 'discount_value', l->'d',
        'line_discount', l->'x')) order by o)
      from jsonb_array_elements(p_lines) with ordinality as e(l, o))),
    'h-' || p_n, ('00000000-0000-4000-8000-00000096a00' || p_user)::uuid) ->> 'status' $$;
create function pg_temp.line(p_n int, p_line int) returns text language sql as $$
  select concat_ws('|', coalesce(discount_type, '-'), coalesce(discount_value::text, '-'), line_discount, net_line_total,
                   charged_unit_price, price_mismatch)
  from public.counter_sale_lines where sale_id = pg_temp.s(p_n) and line_no = p_line $$;
create function pg_temp.reasons(p_n int) returns text[] language sql as $$
  select approval_reasons from public.counter_sales where id = pg_temp.s(p_n) $$;

-- The seller's limit is one sum per sale: price cuts, line discounts and the sale discount.
select is(pg_temp.sell(1, 2, '[{"v":1,"q":1,"p":100,"n":94.49},{"v":2,"q":3,"p":10,"t":"percent","d":10,"n":25.51}]', 7),
  'posted', 'AC-3: 3.00 on a line and 7.00 on the sale are within the limit of 13.00');
select is(pg_temp.line(1, 1), '-|-|0.00|94.49|100.00|f', 'a line without a discount stores none');
select is(pg_temp.line(1, 2), 'percent|10.00|3.00|25.51|10.00|f',
  'a percent keeps what was typed and the amount, and is not a changed price');
select is((select total_amount from public.counter_sales where id = pg_temp.s(1)), 120.00, 'AC-3: the total is 120.00');
select is(pg_temp.sell(2, 2, '[{"v":1,"q":1,"p":100,"n":92.13},{"v":2,"q":3,"p":10,"t":"percent","d":10,"n":24.87}]', 10),
  'posted', 'AC-4: exactly at the limit posts');
select is(pg_temp.sell(3, 2, '[{"v":1,"q":1,"p":100,"n":92.12},{"v":2,"q":3,"p":10,"t":"percent","d":10,"n":24.87}]', 10.01),
  'needs_owner', 'AC-4: 0.01 above the limit waits');
select is(pg_temp.reasons(3), array['discount_limit'], 'AC-4: for the discount limit');
select is(pg_temp.sell(4, 2, '[{"v":1,"q":1,"p":95,"n":95},{"v":2,"q":3,"p":10,"t":"amount","d":8,"n":22}]'),
  'posted', 'a price cut of 5.00 and 8.00 on a line are exactly the limit');
select is(pg_temp.sell(5, 2, '[{"v":1,"q":1,"p":95,"n":95},{"v":2,"q":3,"p":10,"t":"amount","d":8.01,"n":21.99}]'),
  'needs_owner', 'a price cut of 5.00 and 8.01 on a line are above it');
select is(pg_temp.sell(6, 2, '[{"v":2,"q":1,"p":12,"t":"amount","d":2,"n":10}]'),
  'needs_owner', 'AC-6: a raised price does not make room for a discount');
select is(pg_temp.reasons(6), array['discount_limit'], 'AC-6: 2.00 against a limit of 1.00');
select is(pg_temp.sell(7, 2, '[{"v":1,"q":1,"p":100,"n":100},{"v":2,"q":1,"p":10,"t":"percent","d":40,"n":6}]'),
  'posted', 'a large discount on one item passes in a big cart: the limit is per sale');
select is(pg_temp.sell(8, 1, '[{"v":2,"q":3,"p":10,"t":"percent","d":25,"n":22.5}]'), 'posted',
  'AC-5: the owner has no limit');
select is(pg_temp.sell(9, 2, '[{"v":2,"q":3,"p":10,"t":"percent","d":25,"n":22.5}]'), 'needs_owner',
  'AC-5: a seller''s 25% waits');
select is(pg_temp.reasons(9), array['discount_limit', 'below_cost'], 'AC-5: over the limit and below cost');

-- The amount: of the whole line, half up to 1 qəpik, never what the caller says it is.
select is(pg_temp.sell(10, 1, '[{"v":2,"q":3,"p":10,"t":"amount","d":10,"n":20}]'), 'posted', 'AZN off the whole line');
select is(pg_temp.line(10, 1), 'amount|10.00|10.00|20.00|10.00|f', 'AC-2: 3 x 10.00 less 10.00 is exactly 20.00');
select is(pg_temp.sell(11, 1, '[{"v":2,"q":3,"p":3.33,"t":"percent","d":12.5,"n":8.74}]'), 'posted', 'a percent with decimals');
select is(pg_temp.line(11, 1), 'percent|12.50|1.25|8.74|3.33|t', '12.5% of 9.99 is 1.25, once for the line');
select is(pg_temp.sell(12, 1, '[{"v":2,"q":1,"p":0.90,"t":"percent","d":5,"n":0.85}]'), 'posted', 'a half qəpik');
select is(pg_temp.line(12, 1), 'percent|5.00|0.05|0.85|0.90|t', '5% of 0.90 rounds half up to 0.05');
select is(pg_temp.sell(13, 1, '[{"v":2,"q":1,"p":0.10,"t":"percent","d":1,"n":0.10}]'), 'posted',
  'a discount that rounds to 0.00 is accepted');
select is(pg_temp.line(13, 1), 'percent|1.00|0.00|0.10|0.10|t', 'and stored as 0.00');
select is(pg_temp.sell(14, 1, '[{"v":2,"q":3,"p":10,"t":"percent","d":10,"x":0,"n":27}]'), 'posted', 'a made-up amount');
select is(pg_temp.line(14, 1), 'percent|10.00|3.00|27.00|10.00|f', 'is replaced by the worked-out one');

-- Refused, and nothing is recorded.
create function pg_temp.bad(p_line text) returns text language sql as $$
  select format('select pg_temp.sell(90, 1, %L::jsonb)', '[{"v":2,"q":3,"p":10,"n":30,' || p_line || '}]') $$;
select throws_ok(pg_temp.bad('"t":"percent","d":100.01'), 'ST096', null, 'more than 100%');
select throws_ok(pg_temp.bad('"t":"percent","d":0'), 'ST096', null, 'zero');
select throws_ok(pg_temp.bad('"t":"amount","d":-5'), 'ST096', null, 'below zero');
select throws_ok(pg_temp.bad('"t":"amount","d":7.255'), 'ST096', null, 'three decimals');
select throws_ok(pg_temp.bad('"t":"amount","d":30.01'), 'ST096', null, 'more than the line');
select throws_ok(pg_temp.bad('"t":"percent","d":"10"'), 'ST096', null, 'text for a number');
select throws_ok(pg_temp.bad('"t":"half","d":10'), 'ST096', null, 'an unknown type');
select throws_ok(pg_temp.bad('"t":"percent"'), 'ST096', null, 'a type without a value');
select throws_ok(pg_temp.bad('"d":10'), 'ST096', null, 'a value without a type');
select throws_ok($$select pg_temp.sell(91, 2, '[{"v":2,"q":3,"p":10,"t":"percent","d":10,"n":18}]')$$, 'ST023', null,
  'net lines lower than the discounts they name');
select throws_ok($$select pg_temp.sell(92, 2, '[{"v":3,"q":1,"p":50,"t":"percent","d":10,"n":45}]')$$, 'ST097', null,
  'AC-10: a seller''s line discount on a gift box');
select throws_ok($$select pg_temp.sell(93, 1, '[{"v":3,"q":1,"p":50,"t":"amount","d":5,"n":45}]')$$, 'ST097', null,
  'AC-10: the owner''s too');

-- The 0.00 guard looks at the line after its own discount (AC-9).
select throws_ok($$select pg_temp.sell(94, 2, '[{"v":1,"q":1,"p":100,"n":100},{"v":2,"q":1,"p":10,"t":"percent","d":100,"n":0}]')$$,
  'ST093', null, 'AC-9: a seller cannot give a line away');
select throws_ok($$select pg_temp.sell(95, 1, '[{"v":1,"q":1,"p":100,"n":100},{"v":2,"q":1,"p":10,"t":"amount","d":10,"n":0}]', 0, 'gift')$$,
  'ST094', null, 'AC-9: nor the owner while the setting is off');
insert into public.counter_settings (store_id, allow_zero_price_sale) values (public.default_store_id(), true)
  on conflict (store_id) do update set allow_zero_price_sale = true;
select throws_ok($$select pg_temp.sell(96, 1, '[{"v":2,"q":1,"p":10,"t":"percent","d":100,"n":0}]')$$, 'ST095', null,
  'AC-9: with it on, a reason is needed');
select is(pg_temp.sell(97, 1, '[{"v":1,"q":1,"p":100,"n":100},{"v":2,"q":1,"p":10,"t":"percent","d":100,"n":0}]', 0, 'gift'),
  'posted', 'AC-9: with the setting and a reason the owner may');

select * from finish();
rollback;
