import { vi } from "vitest";

// The till's API in the favourites tests (#578): a small shop kept in memory, so a tap, an edit and a price change read
// back what the last request left. Set `slow` to a promise to hold the next lookup by product until it resolves.
const variant = (id: string, colour: string | null, price: number, onHand: number) => ({
  variant_id: id, options: colour ? [{ name: "Rəng", value: colour }] : [], price, on_hand: onHand, available: onHand,
});
const SHOP = {
  sam: { title: "Şam, vanil", variants: [variant("sam-1", null, 10, 24)] },
  kagiz: { title: "Hədiyyə kağızı", variants: [variant("kagiz-1", null, 2, 9)] },
  saat: { title: "Qol saatı", variants: [variant("saat-1", "Qara", 145, 3), variant("saat-2", "Gümüşü", 139, 0)] },
  aciqca: { title: "Açıqca", variants: [variant("aciqca-1", null, 1.5, 9)] },
  sabun: { title: "Sabun", variants: [variant("sabun-1", null, 18, 0)] },
  lavanda: { title: "Şam, lavanda", variants: [variant("lavanda-1", null, 12, 5)] },
};
export type Shop = typeof SHOP;
export type ProductId = keyof Shop;

export const api = {
  shop: structuredClone(SHOP),
  favorites: [] as ProductId[],
  fails: new Set<"list" | "lookup" | "save" | "search">(),
  slow: null as Promise<void> | null,
  lookups: [] as string[],
};
/** What the signed-in person holds; the test files' useAdminRole mock reads it. */
export const access = { keys: [] as string[] };
export const resetApi = (favorites: ProductId[]) => {
  Object.assign(api, { shop: structuredClone(SHOP), favorites, slow: null, lookups: [] });
  api.fails.clear();
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const failed = () => json({ error: "Internal server error" }, 500);
const list = () => json({
  items: api.favorites.map((id) => {
    const prices = api.shop[id].variants.map((v) => v.price);
    return { product_id: id, title: api.shop[id].title, price_min: Math.min(...prices), price_max: Math.max(...prices) };
  }),
});
const lookupItems = (id: ProductId) => (api.shop[id]?.variants ?? []).map((v) => ({
  ...v, product_id: id, sku: v.variant_id, title: api.shop[id].title, image: null, reserved_quantity: 0, pack_quantity: 1,
  reservations: [], box_parts: null,
}));

export const adminFetch = vi.fn(async (url: string, init: { method?: string; body?: string } = {}): Promise<Response> => {
  const { pathname } = new URL(url, "http://x");
  if (pathname.endsWith("/counter/lookup")) {
    const query = new URLSearchParams(JSON.parse(init.body!)); // every search sends its text in the body
    api.lookups.push(query.toString());
    const product = query.get("product_id") as ProductId | null;
    if (product) await api.slow;
    if (api.fails.has("lookup")) return failed();
    if (product) return json({ items: lookupItems(product) });
    if (api.fails.has("search")) return failed();
    // A product's id stands for its barcode; any other text is a part of a name.
    const q = query.get("q")!;
    const names = (Object.keys(api.shop) as ProductId[]).filter((id) => api.shop[id].title.toLocaleLowerCase("az").includes(q.toLocaleLowerCase("az")));
    return json({ items: (q in api.shop ? [q as ProductId] : names).flatMap(lookupItems) });
  }
  if (pathname.includes("/counter/favorites")) {
    const method = init.method ?? "GET";
    if (method === "GET") return api.fails.has("list") ? failed() : list();
    if (api.fails.has("save")) return failed();
    if (method === "POST") api.favorites = [...api.favorites, JSON.parse(init.body!).product_id];
    else api.favorites = api.favorites.filter((id) => !pathname.endsWith(`/${id}`));
    return list();
  }
  return json({});
});
export const adminJson = async (url: string, init?: { method?: string; body?: string }) => {
  const res = await adminFetch(url, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
