-- #492 (docs/archive/design-notes/delivery-v2-phase-1.md §3): a delivery method's kind, its default carrier, the copy on the
-- order and the lock while open orders exist (DL043). Ids use the prefix 00000000-0000-4000-8000-000004920. Every row is
-- rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000004920a01', 'k492-owner@example.invalid'),
  ('00000000-0000-4000-8000-000004920a02', 'k492-buyer@example.invalid');
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = '00000000-0000-4000-8000-000004920a01';
set local session_replication_role = origin;
insert into public.products (id, slug, price) values ('00000000-0000-4000-8000-000004920b00', 'pgtap-k492', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock)
values ('00000000-0000-4000-8000-000004920b01', '00000000-0000-4000-8000-000004920b00', 'K492-V1', 10, true, true);
select public.set_opening_cost('00000000-0000-4000-8000-000004920b01', 1);
insert into public.stock_movements (variant_id, quantity_delta, reason)
values ('00000000-0000-4000-8000-000004920b01', 50, 'manual_adjustment');

create function pg_temp.save(p_id uuid, p_data jsonb) returns uuid language sql as $$ select public.save_delivery_method(p_data, p_id) $$;
create function pg_temp.m(p_name text) returns uuid language sql as $$
  select id from public.delivery_methods where name = p_name and store_id = public.default_store_id() $$;
create function pg_temp.o(p_id text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000004920c' || p_id)::uuid $$;
create function pg_temp.place(p_id uuid, p_method text) returns uuid language sql as $$
  select public.place_order_with_delivery(p_id, '00000000-0000-4000-8000-000004920a02', 'Buyer K', '+994500000492', 'Nizami 3',
    10, 0, 10 + (select price from public.delivery_methods where id = pg_temp.m(p_method)),
    jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-4000-8000-000004920b00',
      'variant_id', '00000000-0000-4000-8000-000004920b01', 'quantity', 1, 'product_price_snapshot', 10,
      'product_title_snapshot', 'K', 'line_total', 10)),
    'Bakı', pg_temp.m(p_method), null, (select price from public.delivery_methods where id = pg_temp.m(p_method)), null) $$;

-- The ready-made set: three own-courier methods and pickup.
select public.add_delivery_preset();
select is((select string_agg(name || ':' || kind, ', ' order by position) from public.delivery_methods
  where store_id = public.default_store_id()),
  'Bakı daxili:own_courier, Sumqayıt və Abşeron:own_courier, Rayonlara:own_courier, Mağazadan götürmə:pickup',
  'the ready-made set has the right kinds');

-- The table keeps kind and is_pickup in step.
select throws_ok($$update public.delivery_methods set kind = 'pickup' where id = pg_temp.m('Rayonlara')$$, '23514', null,
  'kind pickup with is_pickup false is refused');
select throws_ok($$update public.delivery_methods set kind = 'drone' where id = pg_temp.m('Rayonlara')$$, '23514', null,
  'an unknown kind is refused');
select throws_ok($$update public.delivery_methods set default_carrier_name = 'Wolt' where id = pg_temp.m('Rayonlara')$$, '23514', null,
  'a default carrier on an own-courier method is refused');

-- save_delivery_method takes kind and a default carrier.
select pg_temp.save(null, '{"name":"Wolt","price":4,"kind":"external","default_carrier_name":" Wolt "}');
select pg_temp.save(null, '{"name":"Poçt","price":3,"kind":"post"}');
select pg_temp.save(null, '{"name":"Götür 2","price":0,"is_pickup":true}');
select pg_temp.save(null, '{"name":"Kuryer 2","price":2}');
select is((select kind from public.delivery_methods where id = pg_temp.m('Wolt')), 'external', 'an external method is saved');
select is((select row(is_pickup, default_carrier_name)::text from public.delivery_methods where id = pg_temp.m('Wolt')),
  '(f,Wolt)', 'its pickup flag follows the kind and the carrier is trimmed');
select is((select kind from public.delivery_methods where id = pg_temp.m('Poçt')), 'post', 'a post method is saved');
select is((select kind from public.delivery_methods where id = pg_temp.m('Götür 2')), 'pickup',
  'is_pickup alone still makes a pickup method');
select is((select kind from public.delivery_methods where id = pg_temp.m('Kuryer 2')), 'own_courier',
  'no kind and no pickup flag make an own-courier method');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":1,"kind":"drone"}')$$, 'DL040', null, 'an unknown kind is refused');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":1,"kind":"post","is_pickup":true}')$$, 'DL040', null,
  'a kind and a pickup flag that disagree are refused');
select throws_ok($$select pg_temp.save(null, '{"name":"X","price":1,"kind":"own_courier","default_carrier_name":"Wolt"}')$$, 'DL040', null,
  'a default carrier on an own-courier method is refused');
select lives_ok($$select pg_temp.save(pg_temp.m('Wolt'), '{"name":"Wolt","price":5,"is_pickup":false}')$$,
  'an edit from an older screen with no kind');
select is((select kind from public.delivery_methods where id = pg_temp.m('Wolt')), 'external', 'keeps the method''s kind');

-- The order keeps a copy of the kind.
select lives_ok($$select pg_temp.place(pg_temp.o('01'), 'Wolt')$$, 'an order with the external method is placed');
select is((select row(delivery_kind, is_pickup)::text from public.orders where id = pg_temp.o('01')), '(external,f)',
  'the order copies the kind');
select throws_ok($$update public.orders set delivery_kind = 'pickup' where id = pg_temp.o('01')$$, '23514', null,
  'an order kind that disagrees with its pickup flag is refused');

-- The kind is locked while the method has an open order.
select throws_ok($$select pg_temp.save(pg_temp.m('Wolt'), '{"name":"Wolt","price":5,"kind":"post"}')$$, 'DL043', null,
  'a kind change under an open order is refused');
select public.set_order_status(pg_temp.o('01'), 'cancelled'::public.order_status, '00000000-0000-4000-8000-000004920a01');
select lives_ok($$select pg_temp.save(pg_temp.m('Wolt'), '{"name":"Wolt","price":5,"kind":"post"}')$$,
  'once the orders are closed the kind can change');
select is((select delivery_kind from public.orders where id = pg_temp.o('01')), 'external', 'and the closed order keeps its copy');

select * from finish();
rollback;
