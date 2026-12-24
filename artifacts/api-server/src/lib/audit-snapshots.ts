import type { DbHandle } from "./store-db";

/**
 * Readable state of a product for the "Kim nə etdi" log (#651, #652): the fields an owner checks, flattened so
 * `auditDiff` can name each change ("title.az", "price", "categories"). Read before and after a save.
 */
export type ProductAuditSnapshot = Record<string, unknown>;

const PRODUCT_FIELDS = "sku, slug, price, original_price, brand, is_featured, is_on_sale, is_deal_of_day, sort_order";

/** Never throws and never fails the request: a failed read gives null, and the line keeps no old values. */
export async function productAuditSnapshot(admin: DbHandle, productId: string): Promise<ProductAuditSnapshot | null> {
  try {
    return await readSnapshot(admin, productId);
  } catch {
    return null;
  }
}

async function readSnapshot(admin: DbHandle, productId: string): Promise<ProductAuditSnapshot | null> {
  const [product, translations, categories, images, specs] = await Promise.all([
    admin.from("products").select(PRODUCT_FIELDS).eq("id", productId).maybeSingle(),
    admin.from("product_translations").select("lang_code, title, description").eq("product_id", productId),
    admin.from("product_categories").select("category_id").eq("product_id", productId),
    admin.from("product_images").select("url").eq("product_id", productId),
    admin.from("product_specs").select("spec_key, spec_value, sort_order").eq("product_id", productId),
  ]);
  const error = product.error ?? translations.error ?? categories.error ?? images.error ?? specs.error;
  if (error || !product.data) return null;

  const snap: ProductAuditSnapshot = { ...(product.data as Record<string, unknown>) };
  for (const t of (translations.data ?? []) as { lang_code: string; title: string; description: string | null }[]) {
    snap[`title.${t.lang_code}`] = t.title;
    snap[`description.${t.lang_code}`] = t.description ?? null;
  }
  snap.categories = ((categories.data ?? []) as { category_id: string }[]).map((c) => c.category_id).sort();
  // The number of photos is enough for the log; the URLs mean nothing to the owner.
  snap.images = (images.data ?? []).length;
  snap.specs = ((specs.data ?? []) as { spec_key: string; spec_value: string; sort_order: number }[])
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((s) => `${s.spec_key}: ${s.spec_value}`);
  return snap;
}

/** Title of a product in the shop's first language (az, else any), for a log line that outlives the product. */
export function productTitleFrom(snap: ProductAuditSnapshot | null): string | null {
  if (!snap) return null;
  const az = snap["title.az"];
  if (typeof az === "string" && az) return az;
  const any = Object.keys(snap).find((k) => k.startsWith("title.") && typeof snap[k] === "string" && snap[k]);
  return any ? (snap[any] as string) : null;
}
