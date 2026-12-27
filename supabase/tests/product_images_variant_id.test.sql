-- Phase 4 (#754): product_images.variant_id FK, same-product guard, and ON DELETE SET NULL (variant_id).
-- Ids use prefix 00000000-0000-4000-8000-0000000755..; every row is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000755' || lpad(n::text, 2, '0'))::uuid $$;

insert into public.stores (id, slug, name) values
  (pg_temp.id(90), 's755-other', 'Other Store');

insert into public.products (id, slug, price) values
  (pg_temp.id(11), 's755-p1', 20),
  (pg_temp.id(12), 's755-p2', 30);
insert into public.product_variants (id, product_id, sku, price, is_default) values
  (pg_temp.id(21), pg_temp.id(11), 'S755-V1', 20, true),
  (pg_temp.id(22), pg_temp.id(11), 'S755-V2', 25, false),
  (pg_temp.id(23), pg_temp.id(12), 'S755-P2V1', 30, true);

insert into public.products (id, store_id, slug, price) values
  (pg_temp.id(13), pg_temp.id(90), 's755-other-p', 10);
insert into public.product_variants (id, store_id, product_id, sku, price, is_default) values
  (pg_temp.id(24), pg_temp.id(90), pg_temp.id(13), 'S755-OV1', 10, true);

-- 1. Shared image (variant_id NULL) works
select lives_ok(
  $$insert into public.product_images (id, product_id, url, sort_order, source)
    values ('00000000-0000-4000-8000-000000075531', '00000000-0000-4000-8000-000000075511', 'https://example.test/shared.jpg', 0, 'paste')$$,
  'shared image with NULL variant_id inserts cleanly'
);

-- 2. Variant-specific image on same product works
select lives_ok(
  $$insert into public.product_images (id, product_id, variant_id, url, sort_order, source)
    values ('00000000-0000-4000-8000-000000075532', '00000000-0000-4000-8000-000000075511', '00000000-0000-4000-8000-000000075522', 'https://example.test/v2.jpg', 1, 'paste')$$,
  'image linked to same product variant inserts cleanly'
);

-- 3. Mismatched product_id vs variant.product_id rejected (ST223)
select throws_ok(
  $$insert into public.product_images (id, product_id, variant_id, url, sort_order, source)
    values ('00000000-0000-4000-8000-000000075533', '00000000-0000-4000-8000-000000075511', '00000000-0000-4000-8000-000000075523', 'https://example.test/bad.jpg', 2, 'paste')$$,
  'ST223', null, 'image cannot link to another product variant'
);

-- 4. Cross-store variant rejected by composite FK (23503)
select throws_ok(
  $$insert into public.product_images (id, product_id, variant_id, url, sort_order, source)
    values ('00000000-0000-4000-8000-000000075534', '00000000-0000-4000-8000-000000075511', '00000000-0000-4000-8000-000000075524', 'https://example.test/cross.jpg', 3, 'paste')$$,
  '23503', null, 'image cannot link to another store variant'
);

-- 5-6. Deleting variant clears variant_id only (keeps image row and store_id intact)
delete from public.product_variants where id = pg_temp.id(22);
select is(
  (select variant_id from public.product_images where id = pg_temp.id(32)),
  null::uuid,
  'deleting variant sets product_images.variant_id to NULL'
);
select is(
  (select store_id from public.product_images where id = pg_temp.id(32)),
  '00000000-0000-4000-8000-000000000001'::uuid,
  'deleting variant keeps product_images.store_id NOT NULL'
);

-- 7. Updating image variant_id to another product variant is rejected (ST223)
select throws_ok(
  $$update public.product_images set variant_id = '00000000-0000-4000-8000-000000075523' where id = '00000000-0000-4000-8000-000000075531'$$,
  'ST223', null, 'image cannot be updated to point to another product variant'
);

select * from finish();
rollback;
