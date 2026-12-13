import type { StoreDb } from "./store-db";
import { byPosition, visibleCategoryIds } from "./category-visibility";
import { callAdminRpc } from "./db-error";

/** One category row as the public category routes read it (S12). */
export interface PublicCategoryRow {
  id: string;
  slug: string;
  icon_url: string | null;
  parent_id: string | null;
  is_active: boolean;
  position: number;
  previous_slugs: string[];
  category_translations: unknown[];
}

const SELECT = "id, slug, icon_url, parent_id, is_active, position, previous_slugs, category_translations(*)";

/** Every category of the store and the ids the storefront may show. The table is small (a store has tens). */
export async function loadCategories(db: StoreDb): Promise<{ rows: PublicCategoryRow[]; visible: Set<string> }> {
  const { data, error } = await db.from("categories").select(SELECT);
  if (error) throw error;
  const rows = ((data ?? []) as unknown as PublicCategoryRow[]).slice().sort(byPosition);
  return { rows, visible: visibleCategoryIds(rows) };
}

/**
 * Visible products (price above 0) per category, each product once; a main category includes its active
 * subcategories. One database call (category_product_counts, migration 20261213232100). Missing id = 0.
 */
export async function visibleProductCounts(db: StoreDb): Promise<Map<string, number>> {
  const { data, error } = await callAdminRpc(db, "category_product_counts", {});
  if (error) throw error;
  const rows = (data ?? []) as Array<{ category_id: string; product_count: number | string }>;
  return new Map(rows.map((r) => [r.category_id, Number(r.product_count)]));
}

/** The public shape of a category: no status or old links. */
export function publicCategory(row: PublicCategoryRow) {
  return {
    id: row.id,
    slug: row.slug,
    icon_url: row.icon_url,
    parent_id: row.parent_id,
    position: row.position,
    category_translations: row.category_translations,
  };
}
