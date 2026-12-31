import type { storeDb } from "../lib/store-db";
import { variantTitle } from "../lib/variant-title";

type Db = ReturnType<typeof storeDb>;

/** The store_settings key that names the product whose variants are a gift order's packaging choices (#913). */
export const RECIPIENT_WRAP_SETTING = "recipient_wrap_product_id";

export interface RecipientWrapOption {
  variant_id: string;
  label: string;
  price: number;
}

export interface RecipientWrap {
  product_id: string;
  /** The product's Azerbaijani title, for the owner's Settings screen. */
  title: string;
  options: RecipientWrapOption[];
}

/**
 * #913: the shop's packaging choices for a gift order: the active variants of the product the owner picked in
 * Settings › Hədiyyə that can be sold now (untracked, or tracked with stock left), cheapest first. Null when none is picked, the product is gone or archived, or it has no active
 * variant. The product may be hidden from the shop window; the order line is still checked by the database
 * (trg_order_item_product_on_sale lets only this product through hidden). Read with the store's own scope, so a
 * product id of another shop finds nothing.
 */
export async function loadRecipientWrap(db: Db): Promise<RecipientWrap | null> {
  const { data: setting } = await db
    .from("store_settings")
    .select("value")
    .eq("key", RECIPIENT_WRAP_SETTING)
    .maybeSingle();
  const productId = (setting as { value?: string } | null)?.value?.trim();
  if (!productId) return null;

  const { data: product } = await db
    .from("products")
    .select("id, status, product_translations(lang_code, title), product_variants(id, price, archived_at, track_stock, variant_option_values(product_option_values(value, product_option_types(name, sort_order))))")
    .eq("id", productId)
    .maybeSingle();
  const row = product as WrapProductRow | null;
  if (!row || row.status === "archived") return null;

  const title = row.product_translations?.find((t) => t.lang_code === "az")?.title
    ?? row.product_translations?.[0]?.title ?? "";
  const active = (row.product_variants ?? []).filter((v) => !v.archived_at && Number.isFinite(Number(v.price)) && Number(v.price) >= 0);
  const tracked = active.filter((v) => v.track_stock !== false).map((v) => v.id);
  const { data: avail } = tracked.length > 0
    ? await db.from("product_variant_availability").select("variant_id, available_quantity").in("variant_id", tracked)
    : { data: [] };
  const inStock = new Set(((avail ?? []) as Array<{ variant_id: string; available_quantity: number | null }>)
    .filter((a) => a.available_quantity === null || Number(a.available_quantity) >= 1).map((a) => a.variant_id));
  const options = active
    .filter((v) => v.track_stock === false || inStock.has(v.id))
    .map((v) => ({ variant_id: v.id, label: variantTitle(v.variant_option_values, title), price: Number(v.price) }))
    .sort((a, b) => a.price - b.price || a.label.localeCompare(b.label));
  return options.length > 0 ? { product_id: row.id, title, options } : null;
}

type WrapProductRow = {
  id: string;
  status: string | null;
  product_translations: Array<{ lang_code: string; title: string }> | null;
  product_variants: Array<{ id: string; price: number | string; archived_at: string | null; track_stock?: boolean; variant_option_values?: unknown }> | null;
};

/**
 * The order line for the packaging the buyer picked, or null when the pick is not one of the shop's choices now
 * (archived, removed, the setting changed). The route then refuses the order (409 wrap_unavailable) so the checkout
 * reloads the choices: an order is never placed with a packaging the buyer did not see.
 */
export async function wrapOrderItem(
  db: Db,
  variantId: string,
): Promise<{ product_id: string; variant_id: string; quantity: number } | null> {
  const wrap = await loadRecipientWrap(db);
  const option = wrap?.options.find((o) => o.variant_id === variantId);
  return wrap && option ? { product_id: wrap.product_id, variant_id: option.variant_id, quantity: 1 } : null;
}
