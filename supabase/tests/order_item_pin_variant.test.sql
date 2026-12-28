-- #817: order_items pins variant_id on insert and backfills existing NULL lines from their hold or default variant.
-- Ids use prefix 00000000-0000-4000-8000-0000000817..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000817' || lpad(n::text, 2, '0'))::uuid $$;

insert into public.stores (id, slug) values
  (pg_temp.id(90), 's817-other');

insert into auth.users (id, email, raw_app_meta_data) values
  (pg_temp.id(1), 's817-buyer@example.invalid', '{}'::jsonb),
  (pg_temp.id(2), 's817-owner@example.invalid', '{}'::jsonb),
  (pg_temp.id(3), 's817-other-buyer@example.invalid', '{"store_id":"00000000-0000-4000-8000-000000081790"}'::jsonb);
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = pg_temp.id(2);
set local session_replication_role = origin;

insert into public.products (id, slug, price) values
  (pg_temp.id(11), 's817-item', 25),
  (pg_temp.id(13), 's817-bare', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, sort_order, track_stock) values
  (pg_temp.id(21), pg_temp.id(11), 'S817-V1', 25, true, 0, true),
  (pg_temp.id(22), pg_temp.id(11), 'S817-V2', 40, false, 1, true);
select public.set_opening_cost(pg_temp.id(21), 5);
select public.set_opening_cost(pg_temp.id(22), 8);
insert into public.stock_movements (variant_id, quantity_delta, reason) values
  (pg_temp.id(21), 5, 'manual_adjustment'),
  (pg_temp.id(22), 5, 'manual_adjustment');

-- Second store product and default variant to verify store scoping on insert.
insert into public.products (id, store_id, slug, price) values
  (pg_temp.id(12), pg_temp.id(90), 's817-other-p', 15);
insert into public.product_variants (id, store_id, product_id, sku, price, is_default) values
  (pg_temp.id(24), pg_temp.id(90), pg_temp.id(12), 'S817-OTH', 15, true);

-- 1-6. Pinning on insert: default chosen when omitted, explicit non-default kept, cross-store variant never used.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn) values
  (pg_temp.id(31), pg_temp.id(1), 'Buyer', '+994500000817', 'Baku', 65, 65),
  (pg_temp.id(32), pg_temp.id(1), 'Buyer', '+994500000817', 'Baku', 10, 10);
insert into public.order_items (id, order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total) values
  (pg_temp.id(41), pg_temp.id(31), pg_temp.id(11), null, 1, 25, 'Item', 25),
  (pg_temp.id(42), pg_temp.id(31), pg_temp.id(11), pg_temp.id(22), 1, 40, 'Item', 40),
  (pg_temp.id(43), pg_temp.id(32), pg_temp.id(13), null, 1, 10, 'Bare', 10);

insert into public.orders (id, store_id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(91), pg_temp.id(90), pg_temp.id(3), 'Other', '+994500000817', 'Baku', 15, 15);
insert into public.order_items (id, store_id, order_id, product_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
values (pg_temp.id(92), pg_temp.id(90), pg_temp.id(91), pg_temp.id(12), 1, 15, 'Other', 15);
select is((select variant_id from public.order_items where id = pg_temp.id(41)), pg_temp.id(21),
  'line inserted without variant_id gets the default variant');
select is((select variant_id from public.order_items where id = pg_temp.id(42)), pg_temp.id(22),
  'line inserted with an explicit non-default variant keeps it');
select is((select variant_id from public.order_items where id = pg_temp.id(43)), null::uuid,
  'product without a default variant stays NULL');
select throws_ok(
  $$select public.reserve_order_stock('00000000-0000-4000-8000-000000081732', '00000000-0000-4000-8000-000000081702')$$,
  'ST002', null, 'reserve_order_stock refuses a line with no variant (ST002)');
select is((select variant_id from public.order_items where id = pg_temp.id(92)), pg_temp.id(24),
  'second store pins its own store''s default variant');
select throws_ok(
  $$insert into public.order_items (order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
    values ('00000000-0000-4000-8000-000000081731', '00000000-0000-4000-8000-000000081711', '00000000-0000-4000-8000-000000081724', 1, 15, 'x', 15)$$,
  '23503', null, 'another store''s variant cannot be attached to this store''s order line');

-- 7-10. Reserve an order whose line omitted variant_id, then switch default variant: resolution and hold stay on old default.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, delivery_fee_azn, total_azn)
values (pg_temp.id(33), pg_temp.id(1), 'Buyer', '+994500000817', 'Baku', 50, 5, 55);
insert into public.order_items (id, order_id, product_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
values (pg_temp.id(44), pg_temp.id(33), pg_temp.id(11), 2, 25, 'Item', 50);
select public.reserve_order_stock(pg_temp.id(33), pg_temp.id(2));
select public.set_default_variant(pg_temp.id(22));
select is((select variant_id from public.order_item_variants(pg_temp.id(33)) where item_id = pg_temp.id(44)), pg_temp.id(21),
  'order_item_variants still resolves the line to the old default after set_default_variant');
select is((select variant_id from public.reservations where order_item_id = pg_temp.id(44) and status = 'active'), pg_temp.id(21),
  'active hold sits on the old default variant');
select is_empty($$
  select r.id, r.variant_id, v.variant_id as line_variant, r.quantity, i.quantity as line_quantity
  from public.reservations r
  join public.order_items i on i.id = r.order_item_id
  join lateral public.order_item_variants(i.order_id) v on v.item_id = i.id
  where r.status = 'active'
    and (r.variant_id is distinct from v.variant_id or r.quantity > i.quantity)
$$, 'STK-06 condition returns no row after set_default_variant');
select is((select count(*)::int from public.reservations where variant_id = pg_temp.id(22) and status = 'active'), 0,
  'new default variant has no active hold');

-- 11-14. Hand the order to a courier with assign_order_stock: movement is on the old default, new default on_hand unchanged.
select lives_ok(
  $$select public.assign_order_stock('00000000-0000-4000-8000-000000081733', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000081702')$$,
  'assign_order_stock succeeds after default variant changed');
select results_eq(
  $$select variant_id, quantity_delta, reason::text
    from public.stock_movements
    where reference_type = 'order' and reference_id = '00000000-0000-4000-8000-000000081733'$$,
  $$values ('00000000-0000-4000-8000-000000081721'::uuid, -2::numeric(12,3), 'online_sale'::text)$$,
  'stock movement is written on the old default variant');
select is((select on_hand from public.product_variants where id = pg_temp.id(21)), 3::numeric(12,3),
  'old default on_hand decremented by 2');
select is((select on_hand from public.product_variants where id = pg_temp.id(22)), 5::numeric(12,3),
  'new default on_hand is unchanged');

-- 15-16. In another order, release after switching the default leaves no active hold on either variant.
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn)
values (pg_temp.id(34), pg_temp.id(1), 'Buyer', '+994500000817', 'Baku', 40, 40);
insert into public.order_items (id, order_id, product_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
values (pg_temp.id(45), pg_temp.id(34), pg_temp.id(11), 1, 40, 'Item', 40);
select public.reserve_order_stock(pg_temp.id(34), pg_temp.id(2));
select public.set_default_variant(pg_temp.id(21));
select is(public.release_order_holds(pg_temp.id(34), pg_temp.id(2)), 1,
  'release_order_holds releases the held line');
select is((select count(*)::int from public.reservations where variant_id in (pg_temp.id(21), pg_temp.id(22)) and status = 'active'), 0,
  'release leaves no active hold on either variant');

-- 17-22. Backfill: disable pin trigger, create a held NULL line on old default (21) then switch default to (22),
-- and an unheld NULL line, run the migration UPDATE, verify choices.
alter table public.order_items disable trigger trg_order_items_pin_variant;
insert into public.orders (id, user_id, customer_name, customer_phone, delivery_address, subtotal_azn, total_azn) values
  (pg_temp.id(35), pg_temp.id(1), 'Buyer', '+994500000817', 'Baku', 25, 25),
  (pg_temp.id(36), pg_temp.id(1), 'Buyer', '+994500000817', 'Baku', 40, 40),
  (pg_temp.id(37), pg_temp.id(1), 'Buyer', '+994500000817', 'Baku', 25, 25),
  (pg_temp.id(38), pg_temp.id(1), 'Buyer', '+994500000817', 'Baku', 65, 65);
insert into public.order_items (id, order_id, product_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
values (pg_temp.id(46), pg_temp.id(35), pg_temp.id(11), 1, 25, 'Legacy held', 25);
select public.reserve_order_stock(pg_temp.id(35), pg_temp.id(2));
-- Order 38: a NULL line (default 21) and a line that names 22, both handed over before the switch.
insert into public.order_items (id, order_id, product_id, variant_id, quantity, product_price_snapshot, product_title_snapshot, line_total) values
  (pg_temp.id(48), pg_temp.id(37), pg_temp.id(11), null, 1, 25, 'Legacy held then sent', 25),
  (pg_temp.id(49), pg_temp.id(38), pg_temp.id(11), pg_temp.id(22), 1, 40, 'Legacy named', 40),
  (pg_temp.id(50), pg_temp.id(38), pg_temp.id(11), null, 1, 25, 'Legacy unnamed', 25);
select public.reserve_order_stock(pg_temp.id(38), pg_temp.id(2));
select public.assign_order_stock(pg_temp.id(38), '00000000-0000-4000-8000-000000000001', pg_temp.id(2));
-- Order 37: held on 21, handed over after the switch, so the old code took the unit from 22.
select public.reserve_order_stock(pg_temp.id(37), pg_temp.id(2));
select public.set_default_variant(pg_temp.id(22));
select public.assign_order_stock(pg_temp.id(37), '00000000-0000-4000-8000-000000000001', pg_temp.id(2));
insert into public.order_items (id, order_id, product_id, quantity, product_price_snapshot, product_title_snapshot, line_total)
values (pg_temp.id(47), pg_temp.id(36), pg_temp.id(11), 1, 40, 'Legacy unheld', 40);
UPDATE public.order_items AS oi
SET variant_id = resolved.variant_id
FROM (
  SELECT i.store_id,
         i.id,
         COALESCE(
           (SELECT r.variant_id
            FROM public.reservations AS r
            WHERE r.store_id = i.store_id AND r.order_item_id = i.id AND r.status = 'active'
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 1),
           (SELECT m.variant_id
            FROM public.stock_movements AS m
            JOIN public.product_variants AS mv ON mv.id = m.variant_id AND mv.store_id = m.store_id
            WHERE m.store_id = i.store_id AND m.reference_type = 'order' AND m.reference_id = i.order_id::text
              AND m.reason = 'online_sale' AND mv.product_id = i.product_id
            ORDER BY EXISTS (SELECT 1 FROM public.order_items AS o2
                             WHERE o2.order_id = i.order_id AND o2.variant_id = m.variant_id),
                     m.created_at DESC, m.id DESC
            LIMIT 1),
           (SELECT r.variant_id
            FROM public.reservations AS r
            WHERE r.store_id = i.store_id AND r.order_item_id = i.id
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 1),
           (SELECT pv.id
            FROM public.product_variants AS pv
            WHERE pv.store_id = i.store_id AND pv.product_id = i.product_id AND pv.is_default
            LIMIT 1)
         ) AS variant_id
  FROM public.order_items AS i
  WHERE i.variant_id IS NULL
) AS resolved
WHERE oi.store_id = resolved.store_id
  AND oi.id = resolved.id
  AND oi.variant_id IS NULL
  AND resolved.variant_id IS NOT NULL;
alter table public.order_items enable trigger trg_order_items_pin_variant;
select is((select variant_id from public.order_items where id = pg_temp.id(48)), pg_temp.id(22),
  'backfill picks the variant the stock left from, not the finished hold');
select is((select variant_id from public.order_items where id = pg_temp.id(50)), pg_temp.id(21),
  'backfill leaves the movement of another line''s variant to that line');
select is((select variant_id from public.order_items where id = pg_temp.id(46)), pg_temp.id(21),
  'backfill picks the hold''s variant when default changed afterwards');
select is((select variant_id from public.order_items where id = pg_temp.id(47)), pg_temp.id(22),
  'backfill picks the present default when the line has no hold');
select is((select variant_id from public.order_items where id = pg_temp.id(43)), null::uuid,
  'backfill leaves a line with neither hold nor default variant NULL');
select is_empty($$
  select r.id, r.variant_id, v.variant_id as line_variant, r.quantity, i.quantity as line_quantity
  from public.reservations r
  join public.order_items i on i.id = r.order_item_id
  join lateral public.order_item_variants(i.order_id) v on v.item_id = i.id
  where r.status = 'active'
    and (r.variant_id is distinct from v.variant_id or r.quantity > i.quantity)
$$, 'STK-06 condition returns no row after backfill');

select * from finish();
rollback;
