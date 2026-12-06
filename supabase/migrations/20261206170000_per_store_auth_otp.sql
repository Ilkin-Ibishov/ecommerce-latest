-- Per-store sign-in (design note per-store-auth-whatsapp.md, slice 1).
-- 1. handle_new_user takes the store from raw_app_meta_data, which only the server can write.
--    Transitional: with no store in app metadata the column default (first store) still applies,
--    until every createUser caller passes store_id; then this branch becomes a refusal.
-- 2. Index for per-(store, phone) OTP lookups.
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

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE INDEX otp_requests_store_phone_idx
  ON public.otp_requests (store_id, phone, created_at DESC);
