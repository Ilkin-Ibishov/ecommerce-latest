import type { StoreDb } from "./store-db";
import { byPosition, visibleCategoryIds } from "./category-visibility";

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

/** Visible products (price above 0) linked to the category, counted in the database. */
export async function countVisibleProducts(db: StoreDb, categoryId: string): Promise<number> {
  const { count, error } = await db
    .from("product_categories")
    .select("product_id, products!inner(price)", { count: "exact", head: true })
    .eq("category_id", categoryId)
    .gt("products.price", 0);
  if (error) throw error;
  return count ?? 0;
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
