/**
 * Category side of the product import (S12b, design note categories-and-delivery-methods.md §2 rules 2 and 12).
 * A cell names one category: "Name" (any category with that name) or "Main > Sub". Missing ones are created,
 * a missing subcategory under its main category. Never runs on a dry run.
 */
import { callAdminRpc } from "../lib/db-error";
import { categoryCellKey, categoryKey, categoryPath, slugify } from "./product-import";

type Admin = NonNullable<Express.Request["admin"]>;

export interface CategoryRow {
  id: string;
  slug: string;
  parent_id: string | null;
  position?: number | null;
  category_translations: Array<{ title: string }>;
}

export interface CategoryLookup {
  /** Name key, or "main>sub" path key -> category id. */
  categories: Map<string, string>;
  /** Name key of a main category -> its id (a path's main part must be a main category). */
  roots: Map<string, string>;
  categorySlugs: Set<string>;
}

/** Builds the lookup and, per category id, the keys a product in it matches (its names and its paths). */
export function buildCategoryLookup(rows: CategoryRow[]): { lookup: CategoryLookup; keysById: Map<string, string[]> } {
  const categories = new Map<string, string>();
  const roots = new Map<string, string>();
  const categorySlugs = new Set<string>();
  const nameKeys = new Map(rows.map((c) => [c.id, c.category_translations.map((t) => categoryKey(t.title))]));
  const keysById = new Map<string, string[]>();
  // A plain name that several categories share goes to a main category first, then by position and slug.
  const ordered = [...rows].sort((a, b) =>
    Number(a.parent_id !== null) - Number(b.parent_id !== null)
    || (a.position ?? 0) - (b.position ?? 0)
    || a.slug.localeCompare(b.slug));
  for (const c of ordered) {
    categorySlugs.add(c.slug);
    const own = nameKeys.get(c.id) ?? [];
    const paths = c.parent_id ? (nameKeys.get(c.parent_id) ?? []).flatMap((p) => own.map((k) => `${p}>${k}`)) : [];
    keysById.set(c.id, [...own, ...paths]);
    for (const k of own) {
      if (!categories.has(k)) categories.set(k, c.id);
      if (!c.parent_id && !roots.has(k)) roots.set(k, c.id);
    }
    for (const k of paths) categories.set(k, c.id);
  }
  return { lookup: { categories, roots, categorySlugs }, keysById };
}

/** True when the cell's category does not exist yet (shown as "new category" on the preview). */
export function isNewCategory(lookup: CategoryLookup, cell: string): boolean {
  return !lookup.categories.has(categoryCellKey(cell));
}

async function createCategory(admin: Admin, lookup: CategoryLookup, name: string, parentId: string | null) {
  const base = slugify(name) || "category";
  let slug = base;
  for (let n = 2; lookup.categorySlugs.has(slug); n++) slug = `${base}-${n}`;
  const { data, error } = await callAdminRpc(admin, "admin_save_category", {
    p_category_id: null, p_slug: slug, p_icon_url: null, p_parent_id: parentId,
    p_translations: [{ lang_code: "az", title: name }],
  });
  if (error || typeof data !== "string") return { error: error ?? new Error("category create failed") };
  lookup.categorySlugs.add(slug);
  return { id: data };
}

/** The id of the cell's category, creating what is missing. An empty list means no category given. */
export async function resolveCategories(admin: Admin, lookup: CategoryLookup, cells: string[]): Promise<{ ids: string[]; error?: unknown }> {
  const cell = cells[0];
  if (!cell) return { ids: [] };
  const key = categoryCellKey(cell);
  const known = lookup.categories.get(key);
  if (known) return { ids: [known] };
  const path = categoryPath(cell);
  if (!path) return { ids: [], error: new Error("invalid category path") };
  const mainKey = categoryKey(path.main);
  let mainId = lookup.roots.get(mainKey);
  if (!mainId) {
    const made = await createCategory(admin, lookup, path.main, null);
    if (made.error || !made.id) return { ids: [], error: made.error };
    mainId = made.id;
    lookup.roots.set(mainKey, mainId);
    if (!lookup.categories.has(mainKey)) lookup.categories.set(mainKey, mainId);
  }
  if (!path.sub) return { ids: [mainId] };
  const sub = await createCategory(admin, lookup, path.sub, mainId);
  if (sub.error || !sub.id) return { ids: [], error: sub.error };
  lookup.categories.set(key, sub.id);
  const subKey = categoryKey(path.sub);
  if (!lookup.categories.has(subKey)) lookup.categories.set(subKey, sub.id);
  return { ids: [sub.id] };
}
