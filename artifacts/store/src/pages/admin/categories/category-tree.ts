import { getTranslatedField } from "@/lib/utils";

/** S12c: the admin category tree, in the manual order (`position`) the storefront menu follows (rule 6). */
export type Translation = { lang_code: string; title: string };

export interface CategoryNode {
  id: string;
  slug: string;
  icon_url: string | null;
  parent_id: string | null;
  is_active: boolean;
  position: number;
  category_translations: Translation[];
  /** Products linked to this category itself. */
  ownCount: number;
  /** Own products plus the subcategories' (rule 4: the admin shows the same total as the storefront page). */
  productCount: number;
  subcategories: CategoryNode[];
}

export interface CategoryRow {
  id: string;
  slug: string;
  icon_url?: string | null;
  parent_id?: string | null;
  is_active?: boolean | null;
  position?: number | null;
  category_translations?: Translation[] | null;
  product_categories?: Array<{ count?: number }> | null;
}

export const CATEGORY_LANGS = ["az", "ru", "en"] as const;

export function categoryTitle(translations: Translation[], locale: string, fallback: string): string {
  return getTranslatedField(translations, locale, "title", fallback);
}

/** Languages with no name (rule 8 flags them; the storefront falls back to the Azerbaijani name). */
export function missingLanguages(translations: Translation[]): string[] {
  return CATEGORY_LANGS.filter((lang) => !translations.some((t) => t.lang_code === lang && t.title.trim().length > 0));
}

function byPosition(a: CategoryNode, b: CategoryNode): number {
  return a.position - b.position || a.slug.localeCompare(b.slug);
}

export function buildCategoryTree(rows: CategoryRow[]): CategoryNode[] {
  const nodes = rows.map((r): CategoryNode => {
    const own = r.product_categories?.[0]?.count ?? 0;
    return {
      id: r.id,
      slug: r.slug,
      icon_url: r.icon_url ?? null,
      parent_id: r.parent_id ?? null,
      is_active: r.is_active ?? true,
      position: r.position ?? 0,
      category_translations: r.category_translations ?? [],
      ownCount: own,
      productCount: own,
      subcategories: [],
    };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const roots: CategoryNode[] = [];
  for (const n of nodes) {
    const parent = n.parent_id ? byId.get(n.parent_id) : undefined;
    if (parent) parent.subcategories.push(n);
    else roots.push(n);
  }
  for (const root of roots) {
    root.subcategories.sort(byPosition);
    root.productCount = root.ownCount + root.subcategories.reduce((sum, s) => sum + s.ownCount, 0);
  }
  return roots.sort(byPosition);
}

/** The sibling ids with `id` moved one place up (-1) or down (+1); null when it cannot move. */
export function moveInOrder(ids: string[], id: string, dir: -1 | 1): string[] | null {
  const from = ids.indexOf(id);
  const to = from + dir;
  if (from < 0 || to < 0 || to >= ids.length) return null;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Every category but `id` and its subcategories: the places a deleted category's products may move to. */
export function moveTargets(roots: CategoryNode[], id: string): CategoryNode[] {
  const out: CategoryNode[] = [];
  for (const root of roots) {
    if (root.id === id) continue;
    out.push(root);
    for (const sub of root.subcategories) if (sub.id !== id) out.push(sub);
  }
  return out;
}
