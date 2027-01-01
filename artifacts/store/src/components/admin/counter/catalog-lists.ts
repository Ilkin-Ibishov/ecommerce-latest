import type { CounterCatalog, CounterCatalogProduct, CounterFavorite } from "@workspace/api-client-react";

// The till's left menu and its lists (TILL-1, docs/design-notes/till1-left-menu.md), worked out from one catalogue read
// and the favourites. Pure, so the rules are tested without the page.

/** A menu entry: the favourites, one main category, or the products without a category. */
export type MenuEntry =
  | { kind: "favorites"; key: "favorites" }
  | { kind: "category"; key: string; title: string }
  | { kind: "none"; key: "none" };

/** A row of an open list. Quantity and variants are null where the catalogue does not know the product. */
export interface ListRow {
  product_id: string;
  title: string;
  price_min: number;
  price_max: number;
  available: number | null;
  variant_count: number | null;
}

const products = (catalog: CounterCatalog | null): CounterCatalogProduct[] => catalog?.products ?? [];

/**
 * Favourites first when the store has any, then the main categories with something to sell in the shop's order (the
 * server leaves out the others), then "no category" when such a product exists beside them. A store that uses no
 * categories gets no "no category" entry, which would list every product (spec AC 2: with neither favourites nor
 * categories there is no menu and the till looks as before).
 */
export function menuEntries(catalog: CounterCatalog | null, favorites: CounterFavorite[] | null): MenuEntry[] {
  const entries: MenuEntry[] = [];
  if (favorites && favorites.length > 0) entries.push({ kind: "favorites", key: "favorites" });
  for (const c of catalog?.categories ?? []) entries.push({ kind: "category", key: c.id, title: c.title });
  const hasCategories = (catalog?.categories.length ?? 0) > 0;
  if (hasCategories && products(catalog).some((p) => p.category_ids.length === 0)) entries.push({ kind: "none", key: "none" });
  return entries;
}

const toRow = (p: CounterCatalogProduct): ListRow => ({
  product_id: p.product_id, title: p.title, price_min: p.price_min, price_max: p.price_max,
  available: p.available, variant_count: p.variant_count,
});

/** The rows of one entry, in the catalogue's order (by name); the favourites in their own order. */
export function listRows(entry: MenuEntry, catalog: CounterCatalog | null, favorites: CounterFavorite[] | null): ListRow[] {
  const all = products(catalog);
  if (entry.kind === "favorites") {
    const byId = new Map(all.map((p) => [p.product_id, p]));
    return (favorites ?? []).map((f) => {
      const p = byId.get(f.product_id);
      return p ? toRow(p) : { ...f, available: null, variant_count: null };
    });
  }
  if (entry.kind === "none") return all.filter((p) => p.category_ids.length === 0).map(toRow);
  return all.filter((p) => p.category_ids.includes(entry.key)).map(toRow);
}

/**
 * #872: the rows of an open list keep the order they opened in, so a fresh catalogue read never moves a row under the
 * finger. Rows the read added go after them in their own order; a row the read took away is gone.
 */
export function keepOrder(rows: ListRow[], opened: readonly string[]): ListRow[] {
  const at = new Map(opened.map((id, i) => [id, i]));
  const known = rows.filter((r) => at.has(r.product_id)).sort((a, b) => at.get(a.product_id)! - at.get(b.product_id)!);
  return [...known, ...rows.filter((r) => !at.has(r.product_id))];
}

/** The small text before a row's price: how many variants, else the free quantity; nothing where it is not known. */
export function rowNote(row: ListRow): { kind: "variants" | "stock"; count: number } | null {
  if (row.variant_count !== null && row.variant_count > 1) return { kind: "variants", count: row.variant_count };
  if (row.available === null) return null;
  return { kind: "stock", count: row.available };
}

/** How many rows a list draws at first and adds each time it is scrolled to its end. */
export const LIST_PAGE = 50;
