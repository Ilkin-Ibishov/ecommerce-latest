-- Product specifications stored per product; public read, admin write.
create table public.product_specs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  spec_key text not null,
  spec_value text not null,
  sort_order integer not null default 0
);

create index product_specs_product_id_idx on public.product_specs (product_id);

alter table public.product_specs enable row level security;

create policy "ProductSpecs: public read"
  on public.product_specs
  for select
  using (true);

create policy "ProductSpecs: admin write"
  on public.product_specs
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on table public.product_specs from public, anon, authenticated;
grant select on table public.product_specs to anon, authenticated;
grant insert, update, delete on table public.product_specs to authenticated;
