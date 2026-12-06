-- T2 PR 4: a store_api request cannot write or probe another store's rows, even through a
-- SECURITY DEFINER function (which skips RLS). Other callers are unchanged.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into public.stores (id, slug) values ('00000000-0000-4000-8000-0000000000b4', 'pgtap-guard-b');
insert into public.categories (id, slug, store_id) values
  ('00000000-0000-4000-8000-0000000000c3', 'guard-cat-a', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-0000000000c4', 'guard-cat-b', '00000000-0000-4000-8000-0000000000b4');

-- A definer function that writes by id without any store filter: the shape of the admin RPCs.
create function public.t2_probe_touch_category(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.categories set icon_url = 'probe' where id = p_id;
end;
$$;

-- Caller is store_api of store B. The definer function bypasses RLS, so the trigger must stop it.
set local request.jwt.claims = '{"role":"store_api","store_id":"00000000-0000-4000-8000-0000000000b4"}';
select throws_ok(
  $$select public.t2_probe_touch_category('00000000-0000-4000-8000-0000000000c3')$$,
  '42501', null, 'store_api B cannot update a store A row through a definer function');
select lives_ok(
  $$select public.t2_probe_touch_category('00000000-0000-4000-8000-0000000000c4')$$,
  'store_api B can update its own row through a definer function');
select throws_ok(
  $$select public.assert_row_in_store('categories', '00000000-0000-4000-8000-0000000000c3')$$,
  '42501', null, 'assert_row_in_store refuses a row of another store');
select lives_ok(
  $$select public.assert_row_in_store('categories', '00000000-0000-4000-8000-0000000000c4')$$,
  'assert_row_in_store accepts own row');
select throws_ok(
  $$select public.assert_rows_in_store('categories', array['00000000-0000-4000-8000-0000000000c4','00000000-0000-4000-8000-0000000000c3']::uuid[])$$,
  '42501', null, 'assert_rows_in_store refuses a list that contains a foreign row');

-- Other callers are not affected: service_role style context (no store_api claim).
set local request.jwt.claims = '{"role":"service_role"}';
select lives_ok(
  $$select public.t2_probe_touch_category('00000000-0000-4000-8000-0000000000c3')$$,
  'service_role context may still write any store');
select lives_ok(
  $$select public.assert_row_in_store('categories', '00000000-0000-4000-8000-0000000000c3')$$,
  'assert_row_in_store is a no-op outside store_api');

-- service_role that names its store with the x-store-id header is held to it (the API fallback path).
set local request.headers = '{"x-store-id":"00000000-0000-4000-8000-0000000000b4"}';
select is(public.current_store_id(), '00000000-0000-4000-8000-0000000000b4'::uuid,
  'service_role + header: current_store_id is the header store');
select throws_ok(
  $$select public.t2_probe_touch_category('00000000-0000-4000-8000-0000000000c3')$$,
  '42501', null, 'service_role + header B cannot update a store A row');
select lives_ok(
  $$select public.t2_probe_touch_category('00000000-0000-4000-8000-0000000000c4')$$,
  'service_role + header B can update a store B row');

select * from finish();
rollback;
