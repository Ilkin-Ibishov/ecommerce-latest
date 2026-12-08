-- A second store can have its own site_settings row (the old single_row pin is gone).
begin;
create extension if not exists pgtap with schema extensions;
select plan(1);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000d6', 'pgtap-settings-b');

select lives_ok(
  $$insert into public.site_settings (store_id) values ('00000000-0000-4000-8000-0000000000d6')$$,
  'a second store gets its own site_settings row');

select * from finish();
rollback;
