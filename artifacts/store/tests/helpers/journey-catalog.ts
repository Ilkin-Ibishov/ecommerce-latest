import type { TestStore } from "../../../api-server/tests/helpers/test-store";
import type { AuthSession } from "../../../api-server/tests/helpers/auth";
import { apiAs } from "./journey-store";

/** A product the owner made through the admin API (cost required, rules §2), with stock opened by `quantity`. */
export interface JourneyProduct {
  id: string;
  slug: string;
  title: string;
  /** Variant ids in the order of `variants`, or the one default variant. */
  variantIds: string[];
}

export interface ProductSpec {
  title: string;
  price: number;
  cost: number;
  quantity: number;
  /** Two or more make an option matrix (#754): one option type, one variant per value. */
  variants?: { value: string; price: number; cost: number; quantity: number }[];
  status?: "active" | "hidden";
}

const stamp = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function createProduct(store: TestStore, owner: AuthSession, spec: ProductSpec): Promise<JourneyProduct> {
  const slug = `${spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${stamp()}`;
  const base = { slug, price: spec.price, translations: [{ lang_code: "az", title: spec.title }] };
  const body = spec.variants
    ? {
        ...base,
        price: spec.variants[0]!.price,
        option_types: [{ name: "Ölçü", values: spec.variants.map((v) => v.value) }],
        variants: spec.variants.map((v) => ({ option_values: [v.value], price: v.price, cost_price: v.cost })),
      }
    : { ...base, cost_price: spec.cost, initial_quantity: spec.quantity };
  const res = await apiAs<{ id: string }>(store, owner, "POST", "/admin/products", body);
  if (res.status !== 201) throw new Error(`[createProduct] ${res.status} ${JSON.stringify(res.body)}`);
  const { data, error } = await store.db
    .from("product_variants").select("id, sku").eq("product_id", res.body.id).order("created_at");
  if (error || !data) throw new Error(`[createProduct] variants: ${error?.message}`);
  const product = { id: res.body.id, slug, title: spec.title, variantIds: data.map((v) => v.id) };
  const lines = (spec.variants ?? []).map((v, i) => ({ variant_id: product.variantIds[i]!, quantity: v.quantity, unit_cost: v.cost }));
  if (lines.some((l) => l.quantity > 0)) await receiveGoods(store, owner, lines.filter((l) => l.quantity > 0));
  return product;
}

/** Posts a goods receipt (rules §3) for `lines`: the owner's way of bringing stock in. Returns the receipt id. */
export async function receiveGoods(
  store: TestStore, owner: AuthSession, lines: { variant_id: string; quantity: number; unit_cost: number }[],
): Promise<string> {
  const created = await apiAs<{ id: string }>(store, owner, "POST", "/admin/receipts", { note: "journey stock" });
  if (created.status !== 201) throw new Error(`[receiveGoods] receipt ${created.status} ${JSON.stringify(created.body)}`);
  for (const line of lines) {
    const res = await apiAs(store, owner, "POST", `/admin/receipts/${created.body.id}/lines`, line);
    if (res.status !== 201) throw new Error(`[receiveGoods] line ${res.status} ${JSON.stringify(res.body)}`);
  }
  const posted = await apiAs(store, owner, "POST", `/admin/receipts/${created.body.id}/post`, {});
  if (posted.status >= 300) throw new Error(`[receiveGoods] post ${posted.status} ${JSON.stringify(posted.body)}`);
  return created.body.id;
}
