# CNT-008: Unpublished (draft) page text is readable by anyone through the public API key

Status: fixed
Severity: medium
Type: security
Area: Pages (database policy)
Files: supabase/migrations/20261130061537_remote_schema.sql:4167-4170, supabase/migrations/20261130061537_remote_schema.sql:4179-4182, supabase/migrations/20261130061537_remote_schema.sql:5081

## Problem
`pages` limits public reads to `published = true`, but `page_translations` has a SELECT policy
`USING (true)` for `PUBLIC`, and `anon` has SELECT on the table. Anyone holding the storefront's
public Supabase key can read the title, HTML content and meta fields of every draft page.

## Evidence
```sql
-- remote_schema.sql:4167
CREATE POLICY "PageTranslations: public read" ON "public"."page_translations"
  FOR SELECT TO PUBLIC USING (true);
-- remote_schema.sql:4179
CREATE POLICY "Pages: public read published" ON "public"."pages" FOR SELECT TO PUBLIC USING ((published = true));
-- remote_schema.sql:5081
GRANT ... SELECT ... ON TABLE "public"."page_translations" TO "anon", "authenticated";
```
The storefront reads pages only through the API (`routes/pages.ts`, service role), so a stricter
policy breaks nothing that the code shows.

## Impact
Unannounced content (new terms, upcoming promotions written as pages) leaks before the owner
publishes it.

## Fix
New migration (one concern): replace the policy with one that allows SELECT only when the parent page
is published, e.g. `USING (EXISTS (SELECT 1 FROM public.pages p WHERE p.id = page_id AND p.published))`,
plus an admin-all policy mirroring "Pages: admin all".

## Acceptance
- With the anon key, `select * from page_translations` returns rows only for published pages (a pgTAP test under `supabase/tests/`).
- The public `/api/pages/:slug` and the admin editor keep working.

## Resolution
Fixed 2026-12-06 in Round A (`5113c20`). Added migration `supabase/migrations/20261206140000_page_translations_published_rls.sql` replacing `"PageTranslations: public read"` with `"PageTranslations: public read published"` (`EXISTS (... p.id = page_id AND p.store_id = page_translations.store_id AND p.published = true)`) and `"PageTranslations: admin all"`. Updated `supabase/schema.snapshot.txt` via `pnpm db:rebuild --skip-api`. Verified with pgTAP test `supabase/tests/page_translations_rls.test.sql` (255/255 pgTAP assertions passing).
