-- #785: product_variants.option_signature and the one-variant-per-option-combination exclusion.
-- Ids use prefix 00000000-0000-4000-8000-0000000786..; every row is rolled back.
-- The exclusion is deferred and pgTAP runs in one transaction, so tests set it immediate to see the error.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create function pg_temp.id(n int) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000786' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.sig(n int) returns text language sql as $$
  select v.option_signature from public.product_variants v where v.id = pg_temp.id(n) $$;

insert into auth.users (id, email, raw_app_meta_data) values (pg_temp.id(1), 't786-owner@example.invalid', '{}'::jsonb);
set local session_replication_role = replica;
update public.users set role = 'admin', store_role_id = null where id = pg_temp.id(1);
set local session_replication_role = origin;

insert into public.products (id, slug, price) values
  (pg_temp.id(11), 't786-shirt', 10),
  (pg_temp.id(12), 't786-cap', 10);
insert into public.product_variants (id, product_id, sku, price, is_default, sort_order) values
  (pg_temp.id(21), pg_temp.id(11), 'T786-A', 10, true, 0),
  (pg_temp.id(22), pg_temp.id(11), 'T786-B', 10, false, 1),
  (pg_temp.id(23), pg_temp.id(11), 'T786-C', 10, false, 2),
  (pg_temp.id(24), pg_temp.id(11), 'T786-D', 10, false, 3),
  (pg_temp.id(25), pg_temp.id(12), 'T786-E', 10, true, 0);
insert into public.product_option_types (id, product_id, name, sort_order) values
  (pg_temp.id(31), pg_temp.id(11), 'Size', 0),
  (pg_temp.id(32), pg_temp.id(11), 'Colour', 1),
  (pg_temp.id(33), pg_temp.id(12), 'Size', 0);
insert into public.product_option_values (id, option_type_id, value, sort_order) values
  (pg_temp.id(41), pg_temp.id(31), 'S', 0),
  (pg_temp.id(42), pg_temp.id(31), 'M', 1),
  (pg_temp.id(43), pg_temp.id(32), 'Red', 0),
  (pg_temp.id(44), pg_temp.id(32), 'Blue', 1),
  (pg_temp.id(45), pg_temp.id(33), 'S', 0);

-- 1–4. The signature follows insert, update and delete, sorted whatever the insert order.
insert into public.variant_option_values (variant_id, option_value_id) values (pg_temp.id(21), pg_temp.id(43));
insert into public.variant_option_values (variant_id, option_value_id) values (pg_temp.id(21), pg_temp.id(41));
select is(pg_temp.sig(21), pg_temp.id(41)::text || ',' || pg_temp.id(43)::text, 'insert: ids sorted and joined');
update public.variant_option_values set option_value_id = pg_temp.id(44)
where variant_id = pg_temp.id(21) and option_value_id = pg_temp.id(43);
select is(pg_temp.sig(21), pg_temp.id(41)::text || ',' || pg_temp.id(44)::text, 'update: recomputed');
update public.variant_option_values set variant_id = pg_temp.id(22)
where variant_id = pg_temp.id(21) and option_value_id = pg_temp.id(44);
select ok(pg_temp.sig(21) = pg_temp.id(41)::text and pg_temp.sig(22) = pg_temp.id(44)::text,
          'update of variant_id recomputes both variants');
delete from public.variant_option_values where variant_id in (pg_temp.id(21), pg_temp.id(22));
select ok(pg_temp.sig(21) is null and pg_temp.sig(22) is null, 'delete: null when no values are left');

-- 5–6. Two variants without options are fine; every row matches the backfill expression.
select lives_ok($$set constraints public.product_variants_option_signature_excl immediate$$,
                'several variants with no options are fine');
set constraints public.product_variants_option_signature_excl deferred;
insert into public.variant_option_values (variant_id, option_value_id) values
  (pg_temp.id(21), pg_temp.id(41)), (pg_temp.id(21), pg_temp.id(43));
select is_empty($$
  select v.id from public.product_variants v
  where v.option_signature is distinct from (
    select string_agg(vov.option_value_id::text, ',' order by vov.option_value_id)
    from public.variant_option_values vov where vov.variant_id = v.id)
$$, 'every variant carries the backfill shape');

-- 7–9. The same combination twice on one product fails, at the constraint check and not before.
select lives_ok($$
  insert into public.variant_option_values (variant_id, option_value_id) values
    ('00000000-0000-4000-8000-000000078622', '00000000-0000-4000-8000-000000078643'),
    ('00000000-0000-4000-8000-000000078622', '00000000-0000-4000-8000-000000078641')
$$, 'deferred: the duplicate is not refused by the statement');
select throws_ok($$set constraints public.product_variants_option_signature_excl immediate$$,
                 '23P01', null, 'duplicate combination is refused at the check');
delete from public.variant_option_values where variant_id = pg_temp.id(22);
update public.product_variants set archived_at = now() where id = pg_temp.id(23);
insert into public.variant_option_values (variant_id, option_value_id) values (pg_temp.id(23), pg_temp.id(42));
set constraints public.product_variants_option_signature_excl immediate;
select throws_ok($$
  insert into public.variant_option_values (variant_id, option_value_id)
  values ('00000000-0000-4000-8000-000000078624', '00000000-0000-4000-8000-000000078642')
$$, '23P01', null, 'an archived variant keeps its combination');

-- 10. The same signature on two different products is fine (the DB does not tie a value to its product).
select lives_ok($$
  insert into public.variant_option_values (variant_id, option_value_id)
  values ('00000000-0000-4000-8000-000000078625', '00000000-0000-4000-8000-000000078642')
$$, 'same combination on another product');
set constraints public.product_variants_option_signature_excl deferred;

-- The API writes as store_api in its own store.
set local role store_api;
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-000000000001"}';

-- 11–13. admin_update_variant inserts before it deletes: {S} -> {Red} passes through B's {S,Red}.
delete from public.variant_option_values where variant_id = pg_temp.id(21) and option_value_id = pg_temp.id(43);
insert into public.variant_option_values (variant_id, option_value_id) values
  (pg_temp.id(22), pg_temp.id(41)), (pg_temp.id(22), pg_temp.id(43));
select lives_ok(format($$select public.admin_update_variant(%L, %L, %L)$$, pg_temp.id(21), pg_temp.id(1),
  jsonb_build_object('option_value_ids', jsonb_build_array(pg_temp.id(43)))), 'edit through a transient duplicate');
select lives_ok($$set constraints public.product_variants_option_signature_excl immediate$$, 'the final state is accepted');
select is(pg_temp.sig(21), pg_temp.id(43)::text, 'edited variant has its new signature');
set constraints public.product_variants_option_signature_excl deferred;

-- 14–16. Cascades: a deleted variant, a deleted option value, a deleted product.
select lives_ok($$delete from public.product_variants where id = '00000000-0000-4000-8000-000000078622'$$,
                'deleting a variant with option values works');
delete from public.product_option_values where id = pg_temp.id(43);
select is(pg_temp.sig(21), null, 'deleting an option value recomputes the signature');
reset role;
reset request.jwt.claims;
select lives_ok($$delete from public.products where id = '00000000-0000-4000-8000-000000078612'$$,
                'deleting a product with option values works');

select * from finish();
rollback;
