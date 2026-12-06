-- Admin-only private notes for orders. Stored in a separate table rather than a column on
-- public.orders because the "Orders: own" policy lets every signed-in customer read every
-- column of their own orders rows.
create table public.order_admin_notes (
  order_id uuid primary key references public.orders(id) on delete cascade,
  notes text not null,
  updated_at timestamptz not null default now()
);

alter table public.order_admin_notes enable row level security;

create policy "OrderAdminNotes: admin all"
  on public.order_admin_notes
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on table public.order_admin_notes from public, anon, authenticated;
grant select, insert, update, delete on table public.order_admin_notes to authenticated;
