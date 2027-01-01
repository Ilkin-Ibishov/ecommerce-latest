export interface NavPage {
  id: string;
  slug: string;
  title: string;
  show_in_header?: boolean;
  show_in_footer?: boolean;
  sort_order: number;
}

/**
 * Resolves nav page titles: if a page has an empty/whitespace title in the
 * active locale, falls back to the corresponding page's title in `fallbackPages`.
 * Pages that still have an empty title are excluded so blank links are never rendered.
 */
export function resolveNavPages<T extends NavPage>(
  pages: T[],
  fallbackPages: T[] = [],
): T[] {
  const fallbackById = new Map(
    fallbackPages
      .filter((p) => p.title && p.title.trim().length > 0)
      .map((p) => [p.id, p.title.trim()]),
  );

  return pages
    .map((p) => {
      const trimmed = p.title?.trim() ?? "";
      if (trimmed.length > 0) return { ...p, title: trimmed };
      const fb = fallbackById.get(p.id);
      if (fb) return { ...p, title: fb };
      return null;
    })
    .filter((p): p is T => p !== null);
}

/** Route storefront CMS slug `delivery` to the live policies page so footer/header and product page stay in sync. */
export function cmsPageHref(locale: string, slug: string): string {
  return slug === "delivery" ? `/${locale}/policies/delivery` : `/${locale}/page/${slug}`;
}
