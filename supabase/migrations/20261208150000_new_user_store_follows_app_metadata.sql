-- Admin createUser in Auth inserts the auth.users row first and writes app_metadata with an UPDATE right after,
-- so handle_new_user (AFTER INSERT) saw no store and put every new user in the first store. That broke
-- self-serve activation (owner step) and per-store customer sign-in for every store after the first.
-- The same function now also runs after app_metadata.store_id changes and moves the fresh customer row.
-- Applies cleanly to an empty database and to one with rows: no existing row changes until a user's store_id
-- app metadata changes; a row with dependent data cannot be deleted, so the update fails instead of moving it.
CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, extensions, pg_temp
  AS $function$
declare
  v_store uuid;
begin
  begin
    v_store := nullif(new.raw_app_meta_data->>'store_id', '')::uuid;
  exception when invalid_text_representation then
    raise exception 'invalid store_id in app metadata';
  end;

  if v_store is not null and not exists (select 1 from public.stores where id = v_store) then
    raise exception 'unknown store_id in app metadata';
  end if;

  if tg_op = 'UPDATE' then
    if v_store is not null and (old.raw_app_meta_data->>'store_id') is distinct from (new.raw_app_meta_data->>'store_id') then
      delete from public.users where id = new.id and role = 'customer' and store_id is distinct from v_store;
      insert into public.users (id, store_id, phone, email, full_name, role)
      values (new.id, v_store, new.phone, new.email, new.raw_user_meta_data->>'full_name', 'customer')
      on conflict (id) do nothing;
    end if;
    return new;
  end if;

  if v_store is null then
    insert into public.users (id, phone, email, full_name, role)
    values (new.id, new.phone, new.email, new.raw_user_meta_data->>'full_name', 'customer')
    on conflict (id) do nothing;
  else
    insert into public.users (id, store_id, phone, email, full_name, role)
    values (new.id, v_store, new.phone, new.email, new.raw_user_meta_data->>'full_name', 'customer')
    on conflict (id) do nothing;
  end if;
  return new;
end;
$function$;

CREATE TRIGGER trg_new_user_store_sync
  AFTER UPDATE OF raw_app_meta_data ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();
