// TILL-1 the till's left menu worked out from the catalogue and the favourites (catalog-lists.ts), without the page.
import { describe, it, expect } from "vitest";
import type { CounterCatalog, CounterFavorite } from "@workspace/api-client-react";
import { keepOrder, listRows, menuEntries, rowNote } from "@/components/admin/counter/catalog-lists";

const product = (id: string, category_ids: string[], extra: Partial<CounterCatalog["products"][number]> = {}) => ({
  product_id: id, title: id, price_min: 1, price_max: 1, available: 3, variant_count: 1, category_ids, ...extra,
});
const CATALOG: CounterCatalog = {
  categories: [{ id: "c1", title: "Saatlar" }, { id: "c2", title: "Şamlar" }],
  products: [product("a", ["c1"]), product("b", ["c2"]), product("c", []), product("d", ["c1", "c2"])],
};
const FAVS: CounterFavorite[] = [{ product_id: "c", title: "c", price_min: 1, price_max: 1 }, { product_id: "gone", title: "Köhnə", price_min: 2, price_max: 2 }];

describe("menuEntries", () => {
  it("favourites, the categories in the server's order, then no category", () => {
    expect(menuEntries(CATALOG, FAVS).map((e) => e.key)).toEqual(["favorites", "c1", "c2", "none"]);
  });
  it("no favourites entry for an empty or unloaded list", () => {
    expect(menuEntries(CATALOG, []).map((e) => e.key)).toEqual(["c1", "c2", "none"]);
    expect(menuEntries(CATALOG, null).map((e) => e.key)).toEqual(["c1", "c2", "none"]);
  });
  it("no 'no category' entry when every product has one", () => {
    expect(menuEntries({ ...CATALOG, products: CATALOG.products.filter((p) => p.category_ids.length) }, null).map((e) => e.key)).toEqual(["c1", "c2"]);
  });
  it("a store with neither favourites nor categories has no menu; without a catalogue only the favourites", () => {
    expect(menuEntries({ categories: [], products: [product("c", [])] }, [])).toEqual([]);
    expect(menuEntries(null, FAVS).map((e) => e.key)).toEqual(["favorites"]);
  });
});

describe("listRows", () => {
  it("a category holds every product that falls under it", () => {
    expect(listRows({ kind: "category", key: "c1", title: "Saatlar" }, CATALOG, null).map((r) => r.product_id)).toEqual(["a", "d"]);
    expect(listRows({ kind: "none", key: "none" }, CATALOG, null).map((r) => r.product_id)).toEqual(["c"]);
  });
  it("the favourites keep their order; one the catalogue does not know shows its price only", () => {
    expect(listRows({ kind: "favorites", key: "favorites" }, CATALOG, FAVS)).toEqual([
      { product_id: "c", title: "c", price_min: 1, price_max: 1, available: 3, variant_count: 1 },
      { product_id: "gone", title: "Köhnə", price_min: 2, price_max: 2, available: null, variant_count: null },
    ]);
  });
});

describe("rowNote", () => {
  const row = { product_id: "x", title: "x", price_min: 1, price_max: 1 };
  it("variants first, else the free quantity, else nothing", () => {
    expect(rowNote({ ...row, available: 5, variant_count: 3 })).toEqual({ kind: "variants", count: 3 });
    expect(rowNote({ ...row, available: 0, variant_count: 1 })).toEqual({ kind: "stock", count: 0 });
    expect(rowNote({ ...row, available: null, variant_count: 1 })).toBeNull();
  });
});

describe("keepOrder (#872)", () => {
  const rows = (ids: string[]) => ids.map((id) => listRows({ kind: "none", key: "none" }, {
    categories: [{ id: "c1", title: "x" }], products: ids.map((i) => product(i, [])),
  }, null).find((r) => r.product_id === id)!);

  it("keeps the rows in the order the list opened with, new rows after them, gone rows out", () => {
    expect(keepOrder(rows(["b", "new", "a"]), ["a", "gone", "b"]).map((r) => r.product_id)).toEqual(["a", "b", "new"]);
  });

  it("keeps the read's own order when nothing was known at opening", () => {
    expect(keepOrder(rows(["b", "a"]), []).map((r) => r.product_id)).toEqual(["b", "a"]);
  });
});
