import { getTranslatedField } from "@/lib/utils";

/** Main categories in their manual order, each followed by its subcategories (S12c); a sub carries its parent's names. */
type CategoryOptionRow = { id: string; slug: string; parent_id: string | null; position: number | null; category_translations: unknown };
export type CategoryOption = CategoryOptionRow & { parent_translations?: unknown; parent_slug?: string };

export function orderCategoryOptions(rows: CategoryOptionRow[]): CategoryOption[] {
  const byPosition = (a: CategoryOptionRow, b: CategoryOptionRow) => (a.position ?? 0) - (b.position ?? 0) || String(a.slug).localeCompare(String(b.slug));
  const roots = rows.filter((r) => !r.parent_id).sort(byPosition);
  const out: CategoryOption[] = [];
  for (const root of roots) {
    out.push(root);
    for (const sub of rows.filter((r) => r.parent_id === root.id).sort(byPosition)) {
      out.push({ ...sub, parent_translations: root.category_translations, parent_slug: root.slug });
    }
  }
  return out;
}

/** "Main > Sub", in the admin's language. */
export function categoryOptionTitle(cat: CategoryOption, locale: string): string {
  const translated = (rows: unknown, slug: string) => getTranslatedField(rows as Parameters<typeof getTranslatedField>[0], locale, "title", slug);
  const own = translated(cat.category_translations, cat.slug);
  return cat.parent_translations ? `${translated(cat.parent_translations, cat.parent_slug ?? "")} > ${own}` : own;
}
