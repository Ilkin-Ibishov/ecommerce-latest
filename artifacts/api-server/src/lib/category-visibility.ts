/**
 * S12 category visibility (design note categories-and-delivery-methods.md §2 rule 5), for API reads that run as
 * the service role and so bypass the "Categories: public read" policy. Same rule as private.category_is_visible():
 * a category is visible when it is active and, for a subcategory, its main category is active too.
 */
export interface CategoryVisibilityRow {
  id: string;
  parent_id: string | null;
  is_active: boolean;
}

export function visibleCategoryIds<T extends CategoryVisibilityRow>(rows: readonly T[]): Set<string> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const visible = new Set<string>();
  for (const r of rows) {
    if (!r.is_active) continue;
    if (r.parent_id !== null) {
      const parent = byId.get(r.parent_id);
      if (!parent || !parent.is_active) continue;
    }
    visible.add(r.id);
  }
  return visible;
}

/** Siblings in the storefront and admin order: position, then slug. */
export function byPosition<T extends { position: number; slug: string }>(a: T, b: T): number {
  return a.position - b.position || a.slug.localeCompare(b.slug);
}
