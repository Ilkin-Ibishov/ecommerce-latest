import type { OrderDb, OrderItemInput, QuotedOrderItem } from "./order-quote";
import { quoteDelivery } from "@workspace/order-pricing";
import { calculateDiscount } from "../lib/coupon-calc";
import { variantTitle, type VariantOptionEmbedRow } from "../lib/variant-title";
import { productSaleRefusal } from "./product-sale-status";

// S9 (design note s9-manual-orders §3): prices lines staff add to an order at the current list price, as checkout
// does (services/order-quote.ts), without its stock check: the order's own holds would count against it, and the
// database takes the holds again in the same call (ST014 when short).

export type PricedLines = { ok: true; items: QuotedOrderItem[] } | { ok: false; status: number; body: Record<string, unknown> };

type VariantRow = {
  id: string;
  price: number | string | null;
  sku: string | null;
  is_default: boolean | null;
  variant_option_values?: VariantOptionEmbedRow[] | null;
};
type ProductRow = {
  id: string;
  price: number | string | null;
  /** #658: staff may add a hidden product to a phone order (as at the till), never an archived one. */
  status?: string;
  product_translations: { lang_code: string; title: string }[];
  product_variants: VariantRow[] | null;
};

export async function priceLines(db: OrderDb, items: OrderItemInput[]): Promise<PricedLines> {
  if (items.length === 0) return { ok: true, items: [] };
  const { data, error } = await db
    .from("products")
    .select("id, price, status, product_translations(lang_code, title), product_variants(id, price, sku, is_default, variant_option_values(product_option_values(value, product_option_types(name, sort_order))))")
    .in("id", [...new Set(items.map((i) => i.product_id))]);
  if (error || !data) return { ok: false, status: 500, body: { error: "Failed to fetch products" } };
  const products = new Map((data as unknown as ProductRow[]).map((p) => [p.id, p]));
  const priced: QuotedOrderItem[] = [];
  for (const item of items) {
    const product = products.get(item.product_id);
    if (!product) return { ok: false, status: 400, body: { error: "product_not_found", product_id: item.product_id } };
    const refusal = productSaleRefusal(product.status, "manual");
    if (refusal) return { ok: false, status: 409, body: { error: refusal, product_id: item.product_id } };
    const variants = product.product_variants ?? [];
    const variant = item.variant_id
      ? variants.find((v) => v.id === item.variant_id)
      : (variants.find((v) => v.is_default) ?? variants[0]);
    if (item.variant_id && !variant) {
      return { ok: false, status: 400, body: { error: "variant_not_found", product_id: item.product_id } };
    }
    const price = variant ? Number(variant.price) : Number(product.price);
    if (!Number.isFinite(price) || price <= 0) {
      return { ok: false, status: 400, body: { error: "product_unavailable", product_id: item.product_id } };
    }
    const title = product.product_translations.find((t) => t.lang_code === "az")?.title
      ?? product.product_translations[0]?.title ?? "Product";
    priced.push({
      product_id: item.product_id,
      variant_id: variant?.id ?? null,
      quantity: item.quantity,
      product_price_snapshot: price,
      product_title_snapshot: title,
      variant_title_snapshot: variantTitle(variant?.variant_option_values, title),
      sku_snapshot: variant?.sku ?? null,
      line_total: Math.round(price * item.quantity * 100) / 100,
    });
  }
  return { ok: true, items: priced };
}

/** The store's fee for a subtotal (null when the store has no fee rule), as checkout quotes it. */
export async function storeFee(db: OrderDb, subtotal: number): Promise<number | null> {
  const { data } = await db.from("site_settings").select("delivery_fee_azn, free_delivery_threshold_azn").maybeSingle();
  const quote = quoteDelivery(subtotal, {
    delivery_fee_azn: data?.delivery_fee_azn ?? null,
    free_delivery_threshold_azn: data?.free_delivery_threshold_azn ?? null,
  });
  return quote === null ? null : quote.fee;
}

/** Sum of the lines whose variant belongs to a gift box (products.kind 'bundle'): coupons skip them (S13). */
export async function boxLinesTotal(db: OrderDb, lines: { variant_id: string | null; line_total: number }[]): Promise<number> {
  const ids = [...new Set(lines.map((l) => l.variant_id).filter((v): v is string => !!v))];
  if (ids.length === 0) return 0;
  const { data } = await db.from("product_variants").select("id, products!inner ( kind )").in("id", ids);
  const boxes = new Set(((data ?? []) as unknown as { id: string; products: { kind: string } | null }[])
    .filter((v) => v.products?.kind === "bundle").map((v) => v.id));
  return lines.reduce((s, l) => s + (l.variant_id && boxes.has(l.variant_id) ? Math.round(l.line_total * 100) : 0), 0) / 100;
}

/** The discount of the order's coupon on a new subtotal: 0 when the subtotal is under its minimum. */
export async function couponDiscount(db: OrderDb, couponId: string | null, subtotal: number, boxTotal = 0): Promise<number> {
  if (!couponId) return 0;
  const { data: coupon } = await db
    .from("coupons")
    .select("discount_type, discount_value, min_order_amount")
    .eq("id", couponId)
    .maybeSingle();
  if (!coupon) return 0;
  const result = calculateDiscount(
    {
      discount_type: coupon.discount_type as "percentage" | "fixed",
      discount_value: coupon.discount_value,
      min_order_amount: coupon.min_order_amount,
    },
    subtotal,
    subtotal - boxTotal,
  );
  return result.ok ? result.discount_amount : 0;
}
