import { DEFAULT_PAGES, DEFAULT_PAGE_SLUGS, type PageLocale } from "./default-pages-content";

type Db = { from: (table: string) => any };

const LOCALES: PageLocale[] = ["az", "ru", "en"];

/** True when the store already has every default page (so a rerun of provisioning skips seeding). */
export async function defaultPagesExist(db: Db, storeId: string): Promise<boolean> {
  const { data, error } = await db.from("pages").select("slug").eq("store_id", storeId).in("slug", DEFAULT_PAGE_SLUGS);
  if (error) throw new Error(`pages: ${error.message}`);
  return (data ?? []).length >= DEFAULT_PAGE_SLUGS.length;
}

/**
 * Gives a new store published, footer-linked delivery / returns / terms / privacy pages in az, ru and en.
 * Safe to rerun: existing pages and translations (possibly edited by the owner) are left untouched.
 */
export async function seedDefaultPages(db: Db, storeId: string): Promise<void> {
  const pageRows = DEFAULT_PAGE_SLUGS.map((slug, i) => ({
    store_id: storeId, slug, is_system: true, published: true, show_in_footer: true, show_in_header: false, sort_order: i,
  }));
  const up = await db.from("pages").upsert(pageRows, { onConflict: "store_id,slug", ignoreDuplicates: true });
  if (up.error) throw new Error(`pages: ${up.error.message}`);

  const { data: pages, error } = await db.from("pages").select("id, slug").eq("store_id", storeId).in("slug", DEFAULT_PAGE_SLUGS);
  if (error) throw new Error(`pages: ${error.message}`);

  const rows = (pages ?? []).flatMap((p: { id: string; slug: keyof typeof DEFAULT_PAGES }) =>
    LOCALES.map((locale) => ({
      store_id: storeId, page_id: p.id, locale, title: DEFAULT_PAGES[p.slug][locale].title, content: DEFAULT_PAGES[p.slug][locale].html,
    })),
  );
  const tr = await db.from("page_translations").upsert(rows, { onConflict: "page_id,locale", ignoreDuplicates: true });
  if (tr.error) throw new Error(`page_translations: ${tr.error.message}`);
}
