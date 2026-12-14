import { apiJson } from "@/lib/api-client";

/**
 * S12d: the storefront menu reads `GET /api/categories` (design note categories-and-delivery-methods.md §2 rules
 * 5 and 6). The API lists only visible categories, in `position` order, each with its visible product count, so a
 * signed-in seller browsing the shop sees the same menu as a customer.
 */
export interface PublicCategory {
  id: string;
  slug: string;
  icon_url: string | null;
  parent_id: string | null;
  position: number;
  category_translations: Array<{ lang_code: string; title?: string | null }>;
  product_count: number;
}

export interface MenuCategory extends PublicCategory {
  subcategories: PublicCategory[];
}

export function fetchPublicCategories(): Promise<PublicCategory[]> {
  return apiJson<PublicCategory[]>("/categories");
}

/**
 * Main categories in the API's order, each with its subcategories. A category with no visible product is left out
 * (rule 5); a main category's count already includes its subcategories'.
 */
export function buildMenu(rows: PublicCategory[]): MenuCategory[] {
  const shown = rows.filter((r) => r.product_count > 0);
  return shown
    .filter((r) => !r.parent_id)
    .map((root) => ({ ...root, subcategories: shown.filter((r) => r.parent_id === root.id) }));
}
