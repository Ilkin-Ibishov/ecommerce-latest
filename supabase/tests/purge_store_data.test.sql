-- purge_store_data: removes one suspended store completely, leaves every other store untouched, refuses unsafe targets.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into public.stores (id, slug, status) values
  ('00000000-0000-4000-8000-0000000000c1', 'pgtap-purge-gone', 'suspended'),
  ('00000000-0000-4000-8000-0000000000c2', 'pgtap-purge-keep', 'active'),
  ('00000000-0000-4000-8000-0000000000c3', 'pgtap-purge-live', 'active');

insert into public.suppliers (store_id, name) values
  ('00000000-0000-4000-8000-0000000000c1', 'gone supplier'),
  ('00000000-0000-4000-8000-0000000000c2', 'keep supplier');
insert into public.store_settings (store_id, key, value) values
  ('00000000-0000-4000-8000-0000000000c1', 'k', 'gone'),
  ('00000000-0000-4000-8000-0000000000c2', 'k', 'keep');
insert into public.store_domains (store_id, hostname, is_primary) values
  ('00000000-0000-4000-8000-0000000000c1', 'gone.pgtap.invalid', true),
  ('00000000-0000-4000-8000-0000000000c2', 'keep.pgtap.invalid', true);

-- Ledger rows cannot be inserted or deleted by the guards; plant one for each store with guards off, as the purge itself does.
set local session_replication_role = replica;
insert into public.stock_movements (store_id, variant_id, quantity_delta, reason) values
  ('00000000-0000-4000-8000-0000000000c1', gen_random_uuid(), 5, 'manual_adjustment'),
  ('00000000-0000-4000-8000-0000000000c2', gen_random_uuid(), 7, 'manual_adjustment');
set local session_replication_role = origin;

create temp table pre_default as
  select (select count(*) from public.store_settings where store_id = '00000000-0000-4000-8000-000000000001') as n;

select throws_ok($$select public.purge_store_data('00000000-0000-4000-8000-000000000001')$$, '42501', 'the default store cannot be purged', 'default store is refused');
select throws_ok($$select public.purge_store_data('00000000-0000-4000-8000-0000000000c2')$$, '55000', null, 'an active store is refused');
select throws_ok($$select public.purge_store_data('00000000-0000-4000-8000-0000000000ff')$$, 'P0002', 'store not found', 'an unknown store is refused');
select throws_ok($$select public.purge_store_data(null)$$, '22023', 'store_id is required', 'null is refused');

select is((select (public.purge_store_data('00000000-0000-4000-8000-0000000000c1') ->> 'suppliers')::int), 1, 'purge reports the rows it deleted');

select is((select count(*)::int from public.suppliers where store_id = '00000000-0000-4000-8000-0000000000c1'), 0, 'purged store: suppliers gone');
select is((select count(*)::int from public.stock_movements where store_id = '00000000-0000-4000-8000-0000000000c1'), 0, 'purged store: ledger rows gone');
select is((select count(*)::int from public.store_domains where store_id = '00000000-0000-4000-8000-0000000000c1'), 0, 'purged store: hostname freed');
select is((select status from public.stores where id = '00000000-0000-4000-8000-0000000000c1'), 'archived', 'purged store stays as an archived tombstone');

select is(
  (select (select count(*) from public.suppliers where store_id = '00000000-0000-4000-8000-0000000000c2')
        + (select count(*) from public.store_settings where store_id = '00000000-0000-4000-8000-0000000000c2')
        + (select count(*) from public.store_domains where store_id = '00000000-0000-4000-8000-0000000000c2')
        + (select count(*) from public.stock_movements where store_id = '00000000-0000-4000-8000-0000000000c2'))::int,
  4, 'another store keeps every row');
select is((select count(*) from public.store_settings where store_id = '00000000-0000-4000-8000-000000000001'), (select n from pre_default), 'default store settings unchanged');

select * from finish();
rollback;
