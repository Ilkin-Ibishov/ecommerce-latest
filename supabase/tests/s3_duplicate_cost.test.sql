-- S3 / #315: a copied product opens at its source's own cost, never at a cost the owner did not enter.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into public.products (id, slug, price) values
  ('00000000-0000-4000-8000-000000315a00', 'pgtap-315-src', 20),
  ('00000000-0000-4000-8000-000000315b00', 'pgtap-315-novariant', 20);
insert into public.product_variants (id, product_id, sku, price, is_default, track_stock) values
  ('00000000-0000-4000-8000-000000315a01', '00000000-0000-4000-8000-000000315a00', 'S315-A', 20, true, true),
  ('00000000-0000-4000-8000-000000315a02', '00000000-0000-4000-8000-000000315a00', 'S315-B', 20, false, true),
  ('00000000-0000-4000-8000-000000315a03', '00000000-0000-4000-8000-000000315a00', 'S315-C', 20, false, true);
select public.set_opening_cost('00000000-0000-4000-8000-000000315a01', 12.3456, false);
select public.set_opening_cost('00000000-0000-4000-8000-000000315a02', 0, true);
-- S315-C has no cost at all.

create temp table d (name text primary key, id uuid);
insert into d values ('a', public.admin_duplicate_product('00000000-0000-4000-8000-000000315a00'));
insert into d values ('b', public.admin_duplicate_product('00000000-0000-4000-8000-000000315b00'));

create function pg_temp.copy_cost(p_sku_prefix text) returns public.variant_costs language sql as $$
  select vc.* from public.variant_costs vc join public.product_variants pv on pv.id = vc.variant_id
  where pv.product_id = (select id from d where name = 'a') and pv.sku like p_sku_prefix || '%' $$;

select is((pg_temp.copy_cost('S315-A-COPY')).avg_cost, 12.3456::numeric(12,4),
  'a copied variant keeps the source average to 4 decimals');
select is((pg_temp.copy_cost('S315-A-COPY')).opening_cost, 12.35::numeric,
  'and it is the copy''s opening cost (kept at 2 decimals, as for any new variant)');
select is((pg_temp.copy_cost('S315-B-COPY')).cost_is_free, true, 'a free source gives a free copy, tick kept');
select is((select count(*)::int from public.variant_costs vc join public.product_variants pv on pv.id = vc.variant_id
    where pv.product_id = (select id from d where name = 'a') and pv.sku like 'S315-C-COPY%'), 0,
  'a source with no cost gives a copy with no cost, not 0');
select is((select count(*)::int from public.variant_costs vc join public.product_variants pv on pv.id = vc.variant_id
    where pv.product_id = (select id from d where name = 'b')), 0,
  'a product with no variant gives a copy with no cost, not 0');

-- An edit of the copy writes no cost; the owner's first cost becomes its opening cost.
select lives_ok($$select public.admin_save_product((select id from d where name = 'b'),
    null, '{"price": 25, "slug": "pgtap-315-copy-edited"}'::jsonb)$$, 'the copy with no cost can be edited');
select is((select count(*)::int from public.variant_costs vc join public.product_variants pv on pv.id = vc.variant_id
    where pv.product_id = (select id from d where name = 'b')), 0, 'the edit writes no cost 0');
select lives_ok($$select public.set_opening_cost((select pv.id from public.product_variants pv
    where pv.product_id = (select id from d where name = 'b')), 7.5, false)$$,
  'the owner then enters its opening cost');

select * from finish();
rollback;
