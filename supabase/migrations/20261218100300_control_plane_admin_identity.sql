-- Platform admins share auth.users with the stores now (design note control-plane-schema §3).
-- public.handle_new_user gives every new sign-in account a customer row in a store, so a platform admin
-- would show up as a customer of the first store. When an account becomes a platform admin, this removes
-- that customer row, and it refuses an account that is staff, courier or admin in a store, or a customer
-- with store history: the platform admin must use an account of its own.
-- Applies to any database: it adds a function and a trigger and changes no rows.

create function control_plane.detach_platform_admin_from_stores()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.users u where u.id = new.user_id and u.role <> 'customer';
  if found then
    raise exception 'platform admin % is a store member; use a separate account', new.user_id
      using errcode = '23514';
  end if;

  begin
    delete from public.users u where u.id = new.user_id and u.role = 'customer';
  exception when foreign_key_violation then
    raise exception 'platform admin % has store history as a customer; use a separate account', new.user_id
      using errcode = '23514';
  end;

  return new;
end;
$$;

revoke all on function control_plane.detach_platform_admin_from_stores() from public, anon, authenticated, service_role;

create trigger trg_platform_admins_detach
  after insert on control_plane.platform_admins
  for each row execute function control_plane.detach_platform_admin_from_stores();
