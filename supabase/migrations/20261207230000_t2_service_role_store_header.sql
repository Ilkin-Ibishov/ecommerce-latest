-- T2 PR 6a: the API's service-role client can name its store (docs/design-notes/multi-tenancy-t2.md §10).
-- The API holds the service key and cannot mint store_api tokens yet, so every request of a store sends the
-- `x-store-id` header with it. For service_role that header is trusted (only the API has the key), and:
--   * current_store_id() returns it, so column defaults, RPCs and the helpers below see the request's store;
--   * the write guard and the row asserts now also apply to service_role WHEN the header is present, so a
--     route bug cannot write or read-modify another store's row through an RPC.
-- service_role without the header (platform jobs, migrations, tests) behaves as before.

CREATE OR REPLACE FUNCTION public.current_store_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select case r.role
    when 'store_api' then public.jwt_store_id()
    when 'service_role' then public.header_store_id()
    when 'authenticated' then (select u.store_id from public.users u where u.id = auth.uid())
    when 'anon' then public.header_store_id()
  end
  from (
    select coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role', 'anon') as role
  ) r
$$;

CREATE OR REPLACE FUNCTION public.trg_guard_store_api_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
declare
  v_role text := (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role';
  v_store uuid;
begin
  if v_role is distinct from 'store_api'
     and not (v_role = 'service_role' and public.header_store_id() is not null) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    v_store := old.store_id;
  else
    v_store := new.store_id;
  end if;
  if v_store is distinct from public.current_store_id() then
    raise exception 'write outside the request store' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION public.assert_row_in_store(p_table text, p_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
declare
  v_store uuid;
  v_role text := (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role';
begin
  if p_id is null or (v_role is distinct from 'store_api'
     and not (v_role = 'service_role' and public.header_store_id() is not null)) then
    return;
  end if;
  execute format('select store_id from public.%I where id = $1', p_table) into v_store using p_id;
  if v_store is not null and v_store is distinct from public.current_store_id() then
    raise exception 'row belongs to another store' using errcode = '42501';
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION public.assert_rows_in_store(p_table text, p_ids uuid[])
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
declare
  v_foreign boolean;
  v_role text := (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role';
begin
  if p_ids is null or (v_role is distinct from 'store_api'
     and not (v_role = 'service_role' and public.header_store_id() is not null)) then
    return;
  end if;
  execute format('select exists (select 1 from public.%I where id = any($1) and store_id is distinct from $2)', p_table)
    into v_foreign using p_ids, public.current_store_id();
  if v_foreign then
    raise exception 'row belongs to another store' using errcode = '42501';
  end if;
end;
$$;
