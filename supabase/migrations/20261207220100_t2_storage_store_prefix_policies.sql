-- T2 PR 5b: browser-side writes to the two public buckets must stay under "<store_id>/".
-- A RESTRICTIVE policy is ANDed with the existing SiteAssets admin policies, so an admin of store A cannot
-- write into store B's folder or into a bare path. Reads stay public (public buckets).
-- The API writes with the service role, which skips these policies; it must still use the prefix
-- (API thread). Objects uploaded before this change stay where they are; new stores only ever write
-- under their own uuid, so they cannot collide with or overwrite them.

CREATE POLICY store_prefix_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id NOT IN ('product-images', 'site-assets')
    OR (storage.foldername(name))[1] = public.current_store_id()::text);
CREATE POLICY store_prefix_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (bucket_id NOT IN ('product-images', 'site-assets')
    OR (storage.foldername(name))[1] = public.current_store_id()::text)
  WITH CHECK (bucket_id NOT IN ('product-images', 'site-assets')
    OR (storage.foldername(name))[1] = public.current_store_id()::text);
CREATE POLICY store_prefix_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (bucket_id NOT IN ('product-images', 'site-assets')
    OR (storage.foldername(name))[1] = public.current_store_id()::text);
