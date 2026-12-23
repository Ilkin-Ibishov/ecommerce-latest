-- The till's product search in one call (counter_lookup): what it finds, in which order, and every field of an item.
-- Ids use the prefix 00000000-0000-4000-8000-0000000111..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

create function pg_temp.p(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-000000111' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.v(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-000000112' || lpad(n::text, 3, '0'))::uuid $$;
-- SKUs of the items found, in the answer's order.
create function pg_temp.skus(j jsonb) returns text language sql as $$
  select string_agg(i->>'sku', ' ' order by n) from jsonb_array_elements(j->'items') with ordinality x(i, n) $$;
create function pg_temp.item(j jsonb, p_sku text) returns jsonb language sql as $$
  select i from jsonb_array_elements(j->'items') i where i->>'sku' = p_sku $$;

-- on_hand is written by the stock functions only; a test sets it directly, without their triggers.
set local session_replication_role = replica;
insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000001110b0', 'pgtap-lookup-b');
insert into public.products (id, slug, price, kind) values
  (pg_temp.p(1), 'pgtap-lk-1', 10, 'single'), (pg_temp.p(2), 'pgtap-lk-2', 20, 'single'),
  (pg_temp.p(3), 'pgtap-lk-3', 30, 'bundle'), (pg_temp.p(4), 'pgtap-lk-4', 40, 'single'),
  (pg_temp.p(5), 'pgtap-lk-5', 50, 'single'), (pg_temp.p(6), 'pgtap-lk-6', 60, 'single'), (pg_temp.p(7), 'pgtap-lk-7', 70, 'single');
insert into public.product_translations (product_id, lang_code, title) values
  (pg_temp.p(1), 'az', 'Zqx saat'), (pg_temp.p(1), 'ru', 'Zqx часы'),
  (pg_temp.p(2), 'ru', 'Zqx свеча'), (pg_temp.p(2), 'en', 'Zqx candle'),
  (pg_temp.p(3), 'az', 'Zqx qutu'), (pg_temp.p(4), 'az', 'Zqy 100%_x\y'),
  (pg_temp.p(6), 'az', 'Zqz Qız Qalası Şüşə Gülü'), (pg_temp.p(6), 'ru', 'Zqz ёлка'), (pg_temp.p(7), 'az', 'Zqz Klassik Kişi Saat Dəsti');
insert into public.product_variants (id, product_id, sku, price, on_hand, track_stock, sort_order, is_default) values
  (pg_temp.v(1), pg_temp.p(1), 'LK-W-B', 145, 3, true, 2, false), (pg_temp.v(2), pg_temp.p(1), 'LK-W-A', 139.50, 2, true, 1, true),
  (pg_temp.v(3), pg_temp.p(2), 'LK-C', 10, 0, false, 1, true), (pg_temp.v(4), pg_temp.p(3), 'LK-BOX', 99, 1, true, 1, true),
  (pg_temp.v(5), pg_temp.p(4), 'LK-P', 5, 1, true, 1, true), (pg_temp.v(6), pg_temp.p(5), 'LK-NOTITLE', 6, 1, true, 1, true),
  (pg_temp.v(7), pg_temp.p(6), 'LK-QIZ', 7, 1, true, 1, true), (pg_temp.v(8), pg_temp.p(7), 'LK-SET', 8, 1, true, 1, true);
insert into public.product_images (product_id, url, sort_order) values
  (pg_temp.p(1), 'https://x/second.webp', 2), (pg_temp.p(1), 'https://x/first.webp', 1);
insert into public.product_option_types (id, product_id, name, sort_order) values
  (pg_temp.p(101), pg_temp.p(1), 'Ölçü', 2), (pg_temp.p(102), pg_temp.p(1), 'Rəng', 1);
insert into public.product_option_values (id, option_type_id, value) values
  (pg_temp.p(201), pg_temp.p(101), 'M'), (pg_temp.p(202), pg_temp.p(102), 'Qara');
insert into public.variant_option_values (variant_id, option_value_id) values
  (pg_temp.v(1), pg_temp.p(201)), (pg_temp.v(1), pg_temp.p(202));
insert into public.variant_barcodes (variant_id, barcode, pack_quantity, is_primary) values
  (pg_temp.v(1), '9990001110017', 1, true), (pg_temp.v(1), '9990001110024', 6, false);
insert into public.bundle_parts (box_product_id, line_no, variant_id, quantity) values
  (pg_temp.p(3), 2, pg_temp.v(3), 2), (pg_temp.p(3), 1, pg_temp.v(1), 1);
insert into public.reservations (id, reservation_number, variant_id, quantity, customer_name, customer_phone, agreed_price, created_by, status) values
  (pg_temp.p(301), 'LK-R-1', pg_temp.v(2), 1, 'Aysel', '1', 1, pg_temp.p(900), 'active'),
  (pg_temp.p(302), 'LK-R-2', pg_temp.v(1), 3, 'Orxan', '1', 1, pg_temp.p(900), 'active'),
  (pg_temp.p(303), 'LK-R-3', pg_temp.v(1), 1, 'Köhnə', '1', 1, pg_temp.p(900), 'expired');
-- The same names, SKU and barcode in another store.
insert into public.products (id, slug, price, store_id) values (pg_temp.p(50), 'pgtap-lk-1', 10, '00000000-0000-4000-8000-0000001110b0');
insert into public.product_translations (product_id, lang_code, title, store_id) values (pg_temp.p(50), 'az', 'Zqx saat', '00000000-0000-4000-8000-0000001110b0');
insert into public.product_variants (id, product_id, sku, price, store_id) values (pg_temp.v(50), pg_temp.p(50), 'LK-W-A', 1, '00000000-0000-4000-8000-0000001110b0');
insert into public.variant_barcodes (variant_id, barcode, store_id) values (pg_temp.v(50), '9990001110017', '00000000-0000-4000-8000-0000001110b0');
set local session_replication_role = origin;

-- 1-5. An exact barcode wins and carries its pack quantity.
select is(public.counter_lookup('9990001110017')->>'matched_by', 'barcode', 'an exact barcode is a barcode match');
select is(pg_temp.skus(public.counter_lookup('9990001110017')), 'LK-W-B', 'it gives its own variant only, and only of this store');
select is(pg_temp.item(public.counter_lookup('9990001110017'), 'LK-W-B')->'pack_quantity', '1.000'::jsonb, 'a single unit');
select is(pg_temp.item(public.counter_lookup('9990001110024'), 'LK-W-B')->'pack_quantity', '6.000'::jsonb, 'a pack of six');
select is(public.counter_lookup('999000111001'), '{"matched_by": "search", "items": []}'::jsonb, 'part of a barcode is no barcode');

-- 6-13. Name and SKU.
select is(public.counter_lookup('zqx')->>'matched_by', 'search', 'a name is a search');
select is(pg_temp.skus(public.counter_lookup('zqx')), 'LK-C LK-BOX LK-W-A LK-W-B', 'by title, then the product''s own variant order');
select is(pg_temp.skus(public.counter_lookup('ZQX SAAT')), 'LK-W-A LK-W-B', 'capitals do not matter');
select is(pg_temp.skus(public.counter_lookup('candle')), 'LK-C', 'any language''s title is searched');
select is(pg_temp.skus(public.counter_lookup('lk-w')), 'LK-W-A LK-W-B', 'part of a SKU');
select is(pg_temp.skus(public.counter_lookup('100%_x\y')), 'LK-P', 'percent, underscore and backslash match themselves');
select is(pg_temp.skus(public.counter_lookup('1%y')), null, 'percent is no wildcard');
select is(public.counter_lookup('no such thing'), '{"matched_by": "search", "items": []}'::jsonb, 'nothing found');

-- 14-21. Azerbaijani letters, capitals and the order of words do not matter; every word must be there.
select is(pg_temp.skus(public.counter_lookup('zqz qiz qalasi')), 'LK-QIZ', 'typed without Azerbaijani letters');
select is(pg_temp.skus(public.counter_lookup('ZQZ QIZ QALASI')), 'LK-QIZ', 'in capitals with a plain I');
select is(pg_temp.skus(public.counter_lookup('ŞÜŞƏ GÜLÜ')), 'LK-QIZ', 'in Azerbaijani capitals');
select is(pg_temp.skus(public.counter_lookup('zqz елка')), 'LK-QIZ', 'a Russian title typed without ё');
select is(pg_temp.skus(public.counter_lookup('zqz Kişi  Dəsti')), 'LK-SET', 'words that stand apart');
select is(pg_temp.skus(public.counter_lookup('desti kisi zqz')), 'LK-SET', 'words in another order');
select is(pg_temp.skus(public.counter_lookup('zqz kisi qalasi')), null, 'words of two products find neither');
select is(pg_temp.skus(public.counter_lookup('lk-qız')), 'LK-QIZ', 'a SKU typed with an Azerbaijani letter');

-- 22-28. The fields.
select is(pg_temp.item(public.counter_lookup('lk-w'), 'LK-W-B'), jsonb_build_object(
  'variant_id', pg_temp.v(1), 'product_id', pg_temp.p(1), 'sku', 'LK-W-B', 'title', 'Zqx saat', 'image', 'https://x/first.webp',
  'options', '[{"name": "Rəng", "value": "Qara"}, {"name": "Ölçü", "value": "M"}]'::jsonb, 'price', 145.00, 'on_hand', 3.000,
  'available', 0.000, 'reserved_quantity', 3.000, 'pack_quantity', 1, 'installment_max_months', null, 'box_parts', null, 'reservations', jsonb_build_array(
    jsonb_build_object('variant_id', pg_temp.v(1), 'reservation_number', 'LK-R-2', 'customer_name', 'Orxan', 'quantity', 3.000))),
  'every field; nothing is free, so it names who holds it, and only the active hold');
select is(pg_temp.item(public.counter_lookup('lk-w'), 'LK-W-A') - '{variant_id,product_id,image,title,sku}'::text[],
  '{"options": [], "price": 139.50, "on_hand": 2.000, "available": 1.000, "reserved_quantity": 1.000, "pack_quantity": 1, "installment_max_months": null, "box_parts": null, "reservations": []}'::jsonb,
  'one unit is still free, so the hold is not named');
select is(pg_temp.item(public.counter_lookup('LK-C'), 'LK-C')->'available', 'null'::jsonb, 'an item without stock tracking has no number');
select is(pg_temp.item(public.counter_lookup('LK-C'), 'LK-C')->>'title', 'Zqx candle', 'without an AZ title: the first other language');
select is(pg_temp.item(public.counter_lookup('LK-C'), 'LK-C')->'image', 'null'::jsonb, 'no picture');
select is(pg_temp.item(public.counter_lookup('LK-NOTITLE'), 'LK-NOTITLE')->>'title', 'LK-NOTITLE', 'no title at all: the SKU');
select is(pg_temp.item(public.counter_lookup('LK-BOX'), 'LK-BOX')->'box_parts',
  '[{"title": "Zqx saat", "quantity": 1}, {"title": "Zqx candle", "quantity": 2}]'::jsonb, 'a gift box lists its parts in line order');

-- 29-31. A favourite's tap: by product.
select is(public.counter_lookup(p_product_id => pg_temp.p(1))->>'matched_by', 'product', 'by product');
select is(pg_temp.skus(public.counter_lookup(p_product_id => pg_temp.p(1))), 'LK-W-A LK-W-B', 'its variants in their own order');
select is(public.counter_lookup(p_product_id => pg_temp.p(50)), '{"matched_by": "product", "items": []}'::jsonb, 'another store''s product gives nothing');

-- 32-33. At most 20 in a search, the exact SKU among them and first; a product's variants have no limit.
insert into public.product_variants (product_id, sku, price, sort_order)
select pg_temp.p(5), 'LK-M-' || lpad(n::text, 2, '0'), 1, n + 1 from generate_series(1, 25) n;
insert into public.product_variants (product_id, sku, price, sort_order) values (pg_temp.p(5), 'LK-M', 1, 99);
select is(split_part(pg_temp.skus(public.counter_lookup('lk-m')), ' ', 1) || '/' || jsonb_array_length(public.counter_lookup('lk-m')->'items'),
  'LK-M/20', 'an exact SKU comes first and is never cut off');
select is(jsonb_array_length(public.counter_lookup(p_product_id => pg_temp.p(5))->'items'), 27, 'all variants of a product');

-- 34-36. Who may call it, and the store of the request.
select is(has_function_privilege('anon', 'public.counter_lookup(text, uuid)', 'EXECUTE'), false, 'not anon');
select is(has_function_privilege('authenticated', 'public.counter_lookup(text, uuid)', 'EXECUTE'), false, 'not a signed-in browser');
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000001110b0"}';
select set_config('lk.b', (public.counter_lookup('zqx')->'items'->0->>'variant_id') || '/' || jsonb_array_length(public.counter_lookup('zqx')->'items'), true);
reset role;
reset request.jwt.claims;
reset request.headers;
select is(current_setting('lk.b'), pg_temp.v(50) || '/1', 'a request of store B finds only B''s product');

select * from finish();
rollback;
