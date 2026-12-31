import { calculateDiscount } from "../lib/coupon-calc";
import { quoteDelivery, goodsTotal, orderTotal } from "@workspace/order-pricing";
import type { storeDb } from "../lib/store-db";
import { chooseDelivery, loadDeliveryMethods } from "./delivery-methods";
import { variantTitle as variantTitleFor } from "../lib/variant-title";
import { productSaleRefusal, type SaleChannel } from "./product-sale-status";

export type OrderDb = ReturnType<typeof storeDb>;

export interface OrderItemInput {
  product_id: string;
  variant_id?: string;
  quantity: number;
}

export interface OrderQuoteInput {
  items: OrderItemInput[];
  couponCode?: string | null;
  displayedTotal: unknown;
  displayedDeliveryFee?: unknown;
  /** S10: the city and method chosen; required once the store has delivery methods (pickup needs no city, #508). */
  city?: string | null;
  deliveryMethodId?: string | null;
  /**
   * #772 (§2): "online" (default) sells only active products; "manual" (phone orders) also sells hidden ones, as at
   * the till, and refuses only archived ones. The database checks the same (ST215 archived, ST216 hidden online).
   */
  channel?: SaleChannel;
  /**
   * #913: the packaging of a gift order, one unit of a variant of the shop's packaging product
   * (services/recipient-wrap.ts). It may be hidden from the shop window and cost 0; coupons skip it, and the coupon
   * minimum does not count it, so the discount equals what the cart showed before the packaging was picked.
   */
  wrapItem?: OrderItemInput | null;
}

export type QuotedOrderItem = {
  product_id: string;
  variant_id: string | null;
  quantity: number;
  product_price_snapshot: number;
  product_title_snapshot: string;
  variant_title_snapshot: string;
  sku_snapshot: string | null;
  line_total: number;
};

export interface OrderQuote {
  subtotal: number;
  discount: number;
  deliveryFee: number | null;
  netGoods: number;
  total: number;
  couponId: string | null;
  items: QuotedOrderItem[];
  /** S10: set when the store has delivery methods; the order is placed with this city and method. */
  delivery: { city: string | null; methodId: string; methodName: string; isPickup: boolean } | null;
}

export type OrderQuoteResult =
  | { ok: true; quote: OrderQuote }
  | { ok: false; status: number; body: Record<string, unknown> };

/**
 * Prices a cart server-side: reads products, availability, coupon and delivery settings, checks stock and
 * that the total the shopper saw still matches. Reads only; placing the order stays in lib/place-order.ts.
 */
export async function quoteOrder(db: OrderDb, input: OrderQuoteInput): Promise<OrderQuoteResult> {
  const lines = [
    ...input.items.map((item) => ({ item, wrap: false })),
    ...(input.wrapItem ? [{ item: input.wrapItem, wrap: true }] : []),
  ];
  const productIds = lines.map((l) => l.item.product_id);

  const { data: products, error: prodErr } = await db
    .from("products")
    .select("id, price, stock, kind, status, product_translations(lang_code, title), product_variants(id, price, on_hand, sku, is_default, track_stock, archived_at, variant_option_values(product_option_values(value, product_option_types(name, sort_order))))")
    .in("id", productIds);

  if (prodErr || !products) return { ok: false, status: 500, body: { error: "Failed to fetch products" } };

  const productMap = new Map(products.map((p) => [p.id, p]));
  const allVariantIds = products.flatMap((p: any) => ((p.product_variants ?? []) as any[]).map((v) => v.id)).filter(Boolean);
  const { data: availRows, error: availErr } = allVariantIds.length > 0
    ? await (db as any).from("product_variant_availability").select("variant_id, available_quantity").in("variant_id", allVariantIds)
    : { data: [], error: null };
  if (availErr) return { ok: false, status: 500, body: { error: "Failed to check stock availability" } };
  const availMap = new Map<string, number | null>();
  for (const r of availRows ?? []) {
    availMap.set(r.variant_id, r.available_quantity === null ? null : Number(r.available_quantity));
  }

  let subtotal = 0;
  // Gift box lines (S13): coupons skip them; the minimum order still counts them.
  let boxSubtotal = 0;
  // The gift's packaging line (#913): coupons skip it and the minimum does not count it.
  let wrapSubtotal = 0;
  const orderItems: QuotedOrderItem[] = [];
  const requestedByVariant = new Map<string, number>();

  for (const { item, wrap } of lines) {
    const product = productMap.get(item.product_id);
    if (!product) return { ok: false, status: 400, body: { error: `Product not found: ${item.product_id}` } };
    // The packaging is sold online while hidden, like a phone order sells a hidden product; never archived.
    const refusal = productSaleRefusal((product as { status?: string }).status, wrap ? "manual" : input.channel ?? "online");
    if (refusal) return { ok: false, status: 409, body: { error: refusal, product_id: item.product_id } };

    const variants = ((product as any).product_variants ?? []) as any[];
    const activeVariants = variants.filter((v: any) => !v.archived_at);
    const variant = item.variant_id
      ? variants.find((v: any) => v.id === item.variant_id)
      : (activeVariants.find((v: any) => v.is_default) ?? activeVariants[0]);

    if (item.variant_id && !variant) {
      return { ok: false, status: 400, body: { error: "Variant not found", product_id: item.product_id, variant_id: item.variant_id } };
    }
    if (variant?.archived_at) {
      return { ok: false, status: 409, body: { error: "variant_archived", product_id: item.product_id, variant_id: variant.id } };
    }
    // H4: do not fall back to products.price/stock when every variant is archived.
    if (!variant && variants.length > 0 && activeVariants.length === 0) {
      return { ok: false, status: 409, body: { error: "variant_archived", product_id: item.product_id } };
    }

    // H3: untracked variants are always unlimited; sum cumulative requested qty per variant.
    const availableStock = variant
      ? (variant.track_stock === false
          ? null
          : (availMap.has(variant.id) ? availMap.get(variant.id)! : 0))
      : (product.stock ?? 0);
    const cumulativeQty = variant ? (requestedByVariant.get(variant.id) ?? 0) + item.quantity : item.quantity;
    if (variant) requestedByVariant.set(variant.id, cumulativeQty);
    if (availableStock !== null && availableStock < cumulativeQty) {
      return { ok: false, status: 400, body: { error: `Insufficient stock`, product_id: item.product_id } };
    }

    const title = product.product_translations.find((t) => t.lang_code === "az")?.title
      ?? product.product_translations[0]?.title ?? "Product";
    // M8: deterministic tie-break by option type name; C2: store option label only to avoid double titles.
    const variantTitle = variantTitleFor(variant?.variant_option_values, title);
    const itemPrice = variant ? Number(variant.price) : Number(product.price);
    if (!Number.isFinite(itemPrice) || itemPrice < 0 || (itemPrice === 0 && !wrap)) {
      return { ok: false, status: 400, body: { error: "Product is unavailable for purchase", product_id: item.product_id } };
    }
    const lineTotal = itemPrice * item.quantity;
    subtotal += lineTotal;
    if (wrap) wrapSubtotal += lineTotal;
    else if ((product as { kind?: string }).kind === "bundle") boxSubtotal += lineTotal;
    orderItems.push({
      product_id: item.product_id,
      variant_id: variant?.id ?? null,
      quantity: item.quantity,
      product_price_snapshot: itemPrice,
      product_title_snapshot: title,
      variant_title_snapshot: variantTitle,
      sku_snapshot: variant?.sku ?? null,
      line_total: lineTotal,
    });
  }

  let discountAmount = 0;
  let couponId: string | null = null;

  if (input.couponCode) {
    const { data: coupon } = await db
      .from("coupons")
      .select("*")
      .eq("code", input.couponCode.trim().toUpperCase())
      .eq("is_active", true)
      .maybeSingle();

    if (coupon) {
      const now = new Date();
      const notExpired = !coupon.expires_at || new Date(coupon.expires_at) > now;
      const withinMaxUses = !coupon.max_uses || coupon.used_count < coupon.max_uses;

      if (notExpired && withinMaxUses) {
        const result = calculateDiscount(
          {
            discount_type: coupon.discount_type as "percentage" | "fixed",
            discount_value: coupon.discount_value,
            min_order_amount: coupon.min_order_amount,
          },
          subtotal - wrapSubtotal,
          subtotal - boxSubtotal - wrapSubtotal,
        );
        if (result.ok) {
          discountAmount = result.discount_amount;
          couponId = coupon.id;
        }
      }
    }
  }

  const netGoods = goodsTotal(subtotal, discountAmount);
  // S10: a store with delivery methods prices the delivery from the chosen method; one without keeps its fee rule.
  const choice = chooseDelivery(await loadDeliveryMethods(db), input.city, input.deliveryMethodId, netGoods);
  if (choice.kind === "refused") return { ok: false, status: choice.status, body: choice.body };
  let deliveryFee: number | null;
  if (choice.kind === "ok") {
    deliveryFee = choice.fee;
  } else {
    const { data: siteSettings } = await db
      .from("site_settings")
      .select("delivery_fee_azn, free_delivery_threshold_azn")
      .maybeSingle();
    const quote = quoteDelivery(subtotal, {
      delivery_fee_azn: siteSettings?.delivery_fee_azn !== undefined ? siteSettings.delivery_fee_azn : null,
      free_delivery_threshold_azn:
        siteSettings?.free_delivery_threshold_azn !== undefined ? siteSettings.free_delivery_threshold_azn : null,
    });
    deliveryFee = quote !== null ? quote.fee : null;
  }
  const delivery = choice.kind === "ok"
    ? { city: choice.city, methodId: choice.method.id, methodName: choice.method.name, isPickup: choice.method.is_pickup }
    : null;
  const totalAzn = deliveryFee !== null ? orderTotal(subtotal, discountAmount, deliveryFee) : netGoods;

  // Verify displayed_total (and optional displayed_delivery_fee) before mutating stock
  const displayedTotalQ = Math.round(Number(input.displayedTotal) * 100);
  const expectedGoodsTotalQ = Math.round(netGoods * 100);
  const isTotalMismatch = displayedTotalQ !== expectedGoodsTotalQ;
  // A page that sent no fee displayed none ("told at confirmation"); that must match a null server fee.
  const displayedFeeQ = typeof input.displayedDeliveryFee === "number" ? Math.round(input.displayedDeliveryFee * 100) : null;
  const serverFeeQ = deliveryFee === null ? null : Math.round(deliveryFee * 100);
  const isDeliveryFeeMismatch = displayedFeeQ !== serverFeeQ;

  if (isTotalMismatch || isDeliveryFeeMismatch) {
    const prices: Record<string, number> = {};
    const variant_prices: Record<string, number> = {};
    for (const p of products) {
      const variants = (((p as any).product_variants ?? []) as any[]).filter((v: any) => !v.archived_at);
      const defaultVariant = variants.find((v: any) => v.is_default) ?? variants[0];
      prices[p.id] = defaultVariant ? Number(defaultVariant.price) : Number(p.price);
      for (const v of variants) {
        if (v.id) variant_prices[v.id] = Number(v.price);
      }
    }
    return {
      ok: false,
      status: 409,
      body: { error: "total_changed", subtotal, discount: discountAmount, delivery_fee: deliveryFee, total: totalAzn, prices, variant_prices },
    };
  }

  return {
    ok: true,
    quote: { subtotal, discount: discountAmount, deliveryFee, netGoods, total: totalAzn, couponId, items: orderItems, delivery },
  };
}
