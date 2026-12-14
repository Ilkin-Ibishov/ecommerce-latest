import type { DbHandle } from "../lib/store-db";
import { batchPossible, boughtSeparately, maxBoxes, type BoxPart } from "../lib/gift-box-math";

// S13 gift boxes: reads for the box screens (spec AC 14). Cost fields only when `withCost` (the owner).

type Translations = { lang_code: string; title: string }[] | null | undefined;
const titleOf = (t: Translations, fallback: string) =>
  t?.find((x) => x.lang_code === "az")?.title ?? t?.[0]?.title ?? fallback;

type PartRow = {
  line_no: number; variant_id: string; quantity: number; returnable: boolean;
  product_variants: {
    sku: string | null; price: number | string | null; track_stock: boolean;
    products: { product_translations: Translations } | null;
  } | null;
};

export interface GiftBoxDetail {
  id: string; name: string; price: number; sku: string | null; barcode: string | null; variant_id: string;
  on_hand: number; available: number; avg_cost?: number | null;
  parts: Array<{ line_no: number; variant_id: string; title: string; sku: string | null; quantity: number; returnable: boolean;
    price: number; track_stock: boolean; available: number | null; avg_cost?: number | null }>;
  bought_separately: number; saving: number; max_boxes: number | null;
  batches: Array<Record<string, unknown> & { possible: number; held: Record<string, number> }>;
}

async function availabilityOf(db: DbHandle, ids: string[]): Promise<Map<string, number | null>> {
  if (ids.length === 0) return new Map();
  const { data } = await db.from("product_variant_availability").select("variant_id, available_quantity").in("variant_id", ids);
  return new Map((data ?? []).filter((a) => a.variant_id).map((a) => [a.variant_id!, a.available_quantity === null ? null : Number(a.available_quantity)]));
}

async function avgCostOf(db: DbHandle, ids: string[]): Promise<Map<string, number | null>> {
  if (ids.length === 0) return new Map();
  const { data } = await db.from("variant_costs").select("variant_id, avg_cost").in("variant_id", ids);
  return new Map((data ?? []).map((c) => [c.variant_id, c.avg_cost === null ? null : Number(c.avg_cost)]));
}

/** One box, or null when the product is not a box of this store. Throws the database error. */
export async function readGiftBox(db: DbHandle, productId: string, withCost: boolean): Promise<GiftBoxDetail | null> {
  const { data: product, error } = await db.from("products")
    .select("id, kind, product_translations ( lang_code, title ), product_variants ( id, sku, price, on_hand )")
    .eq("id", productId).eq("kind", "bundle").maybeSingle();
  if (error) throw error;
  const variant = product?.product_variants?.[0];
  if (!product || !variant) return null;

  const [partsRes, batchesRes, codesRes] = await Promise.all([
    db.from("bundle_parts").select(`line_no, variant_id, quantity, returnable,
      product_variants ( sku, price, track_stock, products ( product_translations ( lang_code, title ) ) )`)
      .eq("box_product_id", productId).order("line_no"),
    db.from("assembly_batches").select("*").eq("box_product_id", productId).eq("status", "open").order("created_at"),
    db.from("variant_barcodes").select("barcode").eq("variant_id", variant.id).order("is_primary", { ascending: false }).limit(1),
  ]);
  if (partsRes.error) throw partsRes.error;
  if (batchesRes.error) throw batchesRes.error;
  const rows = (partsRes.data ?? []) as unknown as PartRow[];
  const parts: BoxPart[] = rows.map((r) => ({
    variant_id: r.variant_id, quantity: r.quantity, track_stock: r.product_variants?.track_stock ?? true,
    price: Number(r.product_variants?.price ?? 0),
  }));
  const ids = [variant.id, ...parts.map((p) => p.variant_id)];
  const [avail, costs] = await Promise.all([availabilityOf(db, ids), withCost ? avgCostOf(db, ids) : Promise.resolve(new Map())]);

  const batches = batchesRes.data ?? [];
  const { data: holds, error: holdErr } = batches.length
    ? await db.from("reservations").select("assembly_batch_id, variant_id, quantity")
      .in("assembly_batch_id", batches.map((b) => b.id)).eq("status", "active")
    : { data: [], error: null };
  if (holdErr) throw holdErr;

  const price = Number(variant.price ?? 0);
  const sep = boughtSeparately(parts, price);
  return {
    id: product.id,
    name: titleOf(product.product_translations, variant.sku ?? ""),
    price, sku: variant.sku, barcode: codesRes.data?.[0]?.barcode ?? null, variant_id: variant.id,
    on_hand: Number(variant.on_hand),
    available: Math.max(0, avail.get(variant.id) ?? Number(variant.on_hand)),
    ...(withCost ? { avg_cost: costs.get(variant.id) ?? null } : {}),
    parts: rows.map((r, i) => ({
      line_no: r.line_no, variant_id: r.variant_id,
      title: titleOf(r.product_variants?.products?.product_translations, r.product_variants?.sku ?? ""),
      sku: r.product_variants?.sku ?? null, quantity: r.quantity, returnable: r.returnable,
      price: parts[i].price, track_stock: parts[i].track_stock,
      available: parts[i].track_stock ? (avail.get(r.variant_id) ?? null) : null,
      ...(withCost ? { avg_cost: costs.get(r.variant_id) ?? null } : {}),
    })),
    bought_separately: sep.total, saving: sep.saving,
    max_boxes: maxBoxes(parts, avail),
    batches: batches.map((b) => {
      const held = new Map<string, number>();
      for (const h of holds ?? []) {
        if (h.assembly_batch_id === b.id) held.set(h.variant_id, (held.get(h.variant_id) ?? 0) + Number(h.quantity));
      }
      return { ...b, possible: batchPossible(parts, held), held: Object.fromEntries(held) };
    }),
  };
}
