-- #913: a hidden product is sold online only as the shop's packaging product (store_settings
-- recipient_wrap_product_id). Ids use the prefix 00000000-0000-4000-8000-0000000913..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000913' || lpad(n::text, 2, '0'))::uuid $$;

insert into auth.users (id, email, raw_app_meta_data) values (pg_temp.id(1), 's913-buyer@example.invalid', '{}'::jsonb);

-- 11 the packaging product (hidden, a free and a paid variant), 12 another hidden product, 13 an archived one.
insert into public.products (id, slug, price, status) values
  (pg_temp.id(11), 's913-wrap', 0, 'hidden'), (pg_temp.id(12), 's913-hidden', 10, 'hidden');
insert into public.products (id, slug, price) values (pg_temp.id(13), 's913-archived', 10);
insert into public.product_variants (id, product_id, price, is_default, track_stock) values
  (pg_temp.id(21), pg_temp.id(11), 0, true, false), (pg_temp.id(22), pg_temp.id(11), 5, false, false),
  (pg_temp.id(23), pg_temp.id(12), 10, true, true), (pg_temp.id(24), pg_temp.id(13), 10, true, true);
update public.products set status = 'archived' where id = pg_temp.id(13);

insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn) values
  (pg_temp.id(31), pg_temp.id(1), 'B', '+994500000913', 'x', 5, 5);

create function pg_temp.line(p_product uuid, p_variant uuid, p_price numeric) returns void language sql as $$
  insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
  values (pg_temp.id(31), p_product, p_variant, 1, p_price, 'a', p_price) $$;

-- 1. Before the owner picks it, the packaging product is an ordinary hidden product.
select throws_ok($$select pg_temp.line(pg_temp.id(11), pg_temp.id(22), 5)$$, 'ST216', null,
  'an online order refuses a hidden product that is not the packaging');

insert into public.store_settings (key, value) values ('recipient_wrap_product_id', pg_temp.id(11)::text);

-- 2-3. Picked as the packaging, its variants go into an online order, a free one too.
select lives_ok($$select pg_temp.line(pg_temp.id(11), pg_temp.id(22), 5)$$, 'an online order takes the hidden packaging');
select lives_ok($$select pg_temp.line(pg_temp.id(11), pg_temp.id(21), 0)$$, 'and its free choice');

-- 4. Any other hidden product is still refused online.
select throws_ok($$select pg_temp.line(pg_temp.id(12), pg_temp.id(23), 10)$$, 'ST216', null,
  'another hidden product is still refused online');

-- 5. An archived packaging product is still refused.
update public.store_settings set value = pg_temp.id(13)::text where key = 'recipient_wrap_product_id';
select throws_ok($$select pg_temp.line(pg_temp.id(13), pg_temp.id(24), 10)$$, 'ST215', null,
  'an archived product is refused even when it is the packaging');

-- 6. Another shop's setting does not open this shop's hidden product.
update public.store_settings set value = pg_temp.id(12)::text where key = 'recipient_wrap_product_id';
insert into public.stores (id, slug, status) values ('00000000-0000-4000-8000-0000000913f0', 'pgtap-913-other', 'active');
insert into public.store_settings (store_id, key, value)
values ('00000000-0000-4000-8000-0000000913f0', 'recipient_wrap_product_id', pg_temp.id(11)::text);
select throws_ok($$select pg_temp.line(pg_temp.id(11), pg_temp.id(22), 5)$$, 'ST216', null,
  'another shop naming the product as its packaging does not count');

-- 7-8. Set as the packaging, it goes in; with the setting removed, it is refused online again.
select lives_ok($$select pg_temp.line(pg_temp.id(12), pg_temp.id(23), 10)$$, 'the packaging set last is the one that passes');
delete from public.store_settings where key = 'recipient_wrap_product_id' and store_id = public.default_store_id();
select throws_ok($$select pg_temp.line(pg_temp.id(12), pg_temp.id(23), 10)$$, 'ST216', null,
  'with no packaging set, hidden products are refused online');

select * from finish();
rollback;
