-- The two public buckets, with the settings read from the test project on 2026-11-30. Buckets are
-- rows, so the pulled baseline holds their policies but not the buckets themselves.
insert into storage.buckets (id, name, public, file_size_limit)
values
  ('product-images', 'product-images', true, 10485760),
  ('site-assets', 'site-assets', true, 5242880)
on conflict (id) do nothing;
