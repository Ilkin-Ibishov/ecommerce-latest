-- #367 (S16 finding D6, docs/archive/design-notes/service-role-fail-closed.md, owner option A 2026-12-31):
-- a service-role call with no store is refused. Until now the write guard and both row asserts checked
-- service_role only when it sent `x-store-id`; without the header they returned early, so one call that
-- forgot the store could write any store's row. Since #905 every API call names its store, or uses
-- PLATFORM_SCOPE only for tables without this guard (stores, store_domains, store_signups).
-- Now service_role with a missing or malformed header raises 42501. Sessions without JWT claims
-- (migrations, SQL Editor, pgTAP setup, Auth's own triggers) and store_api are unchanged.
-- One known effect: control_plane.detach_platform_admin_from_stores deletes from public.users, so a platform_admins
-- insert through the service-role API key now fails; add platform admins in the SQL Editor (no API code inserts them).
-- Functions only, from their latest bodies (20261207230000); signatures, volatility and grants are kept, so this
-- applies the same to an empty database and to one with rows.

CREATE OR REPLACE FUNCTION public.trg_guard_store_api_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
declare
  v_role text := (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role';
  v_store uuid;
begin
  if v_role = 'service_role' and public.header_store_id() is null then
    raise exception 'service role call without a store' using errcode = '42501';
  end if;
  if v_role is distinct from 'store_api' and v_role is distinct from 'service_role' then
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
  if p_id is null then
    return;
  end if;
  if v_role = 'service_role' and public.header_store_id() is null then
    raise exception 'service role call without a store' using errcode = '42501';
  end if;
  if v_role is distinct from 'store_api' and v_role is distinct from 'service_role' then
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
  if p_ids is null then
    return;
  end if;
  if v_role = 'service_role' and public.header_store_id() is null then
    raise exception 'service role call without a store' using errcode = '42501';
  end if;
  if v_role is distinct from 'store_api' and v_role is distinct from 'service_role' then
    return;
  end if;
  execute format('select exists (select 1 from public.%I where id = any($1) and store_id is distinct from $2)', p_table)
    into v_foreign using p_ids, public.current_store_id();
  if v_foreign then
    raise exception 'row belongs to another store' using errcode = '42501';
  end if;
end;
$$;
