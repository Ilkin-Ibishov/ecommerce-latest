-- CNT-008: Restrict public read access on page_translations to published pages only,
-- matching the visibility rule on public.pages, and add an explicit admin-all policy.

DROP POLICY "PageTranslations: public read" ON public.page_translations;

CREATE POLICY "PageTranslations: public read published"
  ON public.page_translations
  FOR SELECT
  TO PUBLIC
  USING (
    EXISTS (
      SELECT 1
      FROM public.pages p
      WHERE p.id = page_id
        AND p.store_id = page_translations.store_id
        AND p.published = true
    )
  );

CREATE POLICY "PageTranslations: admin all"
  ON public.page_translations
  FOR ALL
  TO PUBLIC
  USING (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = auth.uid()
        AND u.role = 'admin'::text
    )
  );
