-- Fix Supabase Security Advisor "Security Definer View" on
-- public.product_variant_public_availability.
--
-- The view must let shoppers read available_quantity without reading
-- product_variants or reservations (anon has no grant on them). Until now it did that by
-- running as its owner. Now the view is security_invoker and reads through a SECURITY
-- DEFINER function in a schema PostgREST does not expose. The function returns only
-- variant_id, product_id and available_quantity, never on_hand, reserved or deficit.
-- Callers keep using the same view name and columns.

create schema private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

create function private.public_variant_availability()
returns table (variant_id uuid, product_id uuid, available_quantity numeric(12,3))
language sql
stable
security definer
set search_path = ''
as $$
  select a.variant_id, a.product_id, a.available_quantity
  from public.product_variant_availability a
$$;

revoke all on function private.public_variant_availability() from public;
grant execute on function private.public_variant_availability() to anon, authenticated, service_role;

drop view public.product_variant_public_availability;

create view public.product_variant_public_availability
with (security_invoker = true) as
  select variant_id, product_id, available_quantity
  from private.public_variant_availability();

revoke all on public.product_variant_public_availability from public, anon, authenticated;
grant select on public.product_variant_public_availability to anon, authenticated, service_role;
