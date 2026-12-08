import { Router } from "express";
import { storeDb } from "../lib/store-db";
import { requireUser } from "../middlewares/requireUser";
import { validate } from "../middlewares/validate";
import { platformStatus } from "../middlewares/platformStatus";
import { queueNotification } from "../lib/notifications";
import { calculateDiscount } from "../lib/coupon-calc";
import { placeOrder } from "../lib/place-order";
import { orderRateLimit } from "../middlewares/rateLimits";
import { quoteDelivery, goodsTotal, orderTotal } from "@workspace/order-pricing";
import { OrderBodySchema } from "./admin/schemas";
import { param } from "../lib/param";

const router = Router();

interface OrderItemInput {
  product_id: string;
  variant_id?: string;
  quantity: number;
}

router.post("/orders", platformStatus("order_submit"), requireUser, orderRateLimit, validate(OrderBodySchema), async (req, res) => {
  const user = { id: req.authUser!.id };

  const {
    items,
    customer_name,
    customer_phone,
    delivery_address,
    notes,
    coupon_code,
    displayed_total,
    displayed_delivery_fee,
  } = req.body;

  const admin = storeDb(req);
  const productIds = (items as OrderItemInput[]).map((i) => i.product_id);

  const { data: products } = await admin
    .from("products")
    .select("id, price, stock, product_translations(lang_code, title), product_variants(id, price, on_hand, sku, is_default)")
    .in("id", productIds);

  if (!products) return res.status(500).json({ error: "Failed to fetch products" });

  const productMap = new Map(products.map((p) => [p.id, p]));
  const allVariantIds = products.flatMap((p: any) => ((p.product_variants ?? []) as any[]).map((v) => v.id)).filter(Boolean);
  const { data: availRows } = allVariantIds.length > 0
    ? await (admin as any).from("product_variant_availability").select("variant_id, available_quantity").in("variant_id", allVariantIds)
    : { data: [] };
  const availMap = new Map<string, number | null>();
  for (const r of availRows ?? []) {
    availMap.set(r.variant_id, r.available_quantity === null ? null : Number(r.available_quantity));
  }
  let subtotal = 0;
  const orderItems = [];

  for (const item of items as OrderItemInput[]) {
    const product = productMap.get(item.product_id);
    if (!product) return res.status(400).json({ error: `Product not found: ${item.product_id}` });

    const variants = ((product as any).product_variants ?? []) as any[];
    const variant = item.variant_id
      ? variants.find((v: any) => v.id === item.variant_id)
      : (variants.find((v: any) => v.is_default) ?? variants[0]);

    const availableStock = variant
      ? (availMap.has(variant.id) ? availMap.get(variant.id)! : Number(variant.on_hand))
      : (product.stock ?? 0);
    if (availableStock !== null && availableStock < item.quantity) {
      return res.status(400).json({ error: `Insufficient stock`, product_id: item.product_id });
    }

    const title = product.product_translations.find((t) => t.lang_code === "az")?.title
      ?? product.product_translations[0]?.title ?? "Product";
    const itemPrice = variant ? Number(variant.price) : Number(product.price);
    if (!Number.isFinite(itemPrice) || itemPrice <= 0) {
      return res.status(400).json({ error: "Product is unavailable for purchase", product_id: item.product_id });
    }
    const lineTotal = itemPrice * item.quantity;
    subtotal += lineTotal;
    orderItems.push({
      product_id: item.product_id,
      variant_id: variant?.id ?? null,
      quantity: item.quantity,
      product_price_snapshot: itemPrice,
      product_title_snapshot: title,
      variant_title_snapshot: title,
      sku_snapshot: variant?.sku ?? null,
      line_total: lineTotal,
    });
  }

  let discountAmount = 0;
  let couponId: string | null = null;

  if (coupon_code) {
    const { data: coupon } = await admin
      .from("coupons")
      .select("*")
      .eq("code", coupon_code.trim().toUpperCase())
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
          subtotal,
        );
        if (result.ok) {
          discountAmount = result.discount_amount;
          couponId = coupon.id;
        }
      }
    }
  }

  const { data: siteSettings } = await admin
    .from("site_settings")
    .select("delivery_fee_azn, free_delivery_threshold_azn")
    .maybeSingle();

  const settings = {
    delivery_fee_azn: siteSettings?.delivery_fee_azn !== undefined ? siteSettings.delivery_fee_azn : null,
    free_delivery_threshold_azn:
      siteSettings?.free_delivery_threshold_azn !== undefined ? siteSettings.free_delivery_threshold_azn : null,
  };

  const quote = quoteDelivery(subtotal, settings);
  const deliveryFee = quote !== null ? quote.fee : null;
  const netGoods = goodsTotal(subtotal, discountAmount);
  const totalAzn = deliveryFee !== null ? orderTotal(subtotal, discountAmount, deliveryFee) : netGoods;

  // Verify displayed_total (and optional displayed_delivery_fee) before mutating stock
  const displayedTotalQ = Math.round(Number(displayed_total) * 100);
  const expectedGoodsTotalQ = Math.round(netGoods * 100);
  const isTotalMismatch = displayedTotalQ !== expectedGoodsTotalQ;
  // A page that sent no fee displayed none ("told at confirmation"); that must match a null server fee.
  const displayedFeeQ = typeof displayed_delivery_fee === "number" ? Math.round(displayed_delivery_fee * 100) : null;
  const serverFeeQ = deliveryFee === null ? null : Math.round(deliveryFee * 100);
  const isDeliveryFeeMismatch = displayedFeeQ !== serverFeeQ;

  if (isTotalMismatch || isDeliveryFeeMismatch) {
    const prices: Record<string, number> = {};
    for (const p of products) {
      const variants = ((p as any).product_variants ?? []) as any[];
      const defaultVariant = variants.find((v: any) => v.is_default) ?? variants[0];
      prices[p.id] = defaultVariant ? Number(defaultVariant.price) : Number(p.price);
    }

    res.status(409).json({
      error: "total_changed",
      subtotal,
      discount: discountAmount,
      delivery_fee: deliveryFee,
      total: totalAzn,
      prices,
    });
    return;
  }

  // One database transaction: stock, order, items, history and coupon redemption (see lib/place-order.ts).
  const orderId = crypto.randomUUID();
  const placed = await placeOrder(
    admin,
    {
      orderId,
      userId: user.id,
      customerName: customer_name,
      customerPhone: customer_phone,
      deliveryAddress: delivery_address,
      notes: notes ?? null,
      subtotal,
      discount: discountAmount,
      deliveryFee,
      total: totalAzn,
      couponId,
      items: orderItems,
    },
  );
  if (!placed.ok) {
    res.status(placed.status).json(placed.body);
    return;
  }
  const order = { id: orderId };

  // Queue WhatsApp notification (fire-and-forget; never blocks order response)
  queueNotification({
    userId: user.id,
    type: "order_confirmed",
    recipient: customer_phone,
    payload: {
      order_id: order.id,
      goods: netGoods,
      delivery_fee: deliveryFee,
      total: totalAzn,
      item_count: orderItems.length,
      status: "confirmed",
    },
  }).catch(() => {});

  req.log.info({ event: "order_created", store_id: req.store?.id, order_id: order.id, total_azn: totalAzn, item_count: orderItems.length }, "order_created");
  res.status(201).json({
    success: true,
    orderId: order.id,
    total: totalAzn,
    delivery_fee: deliveryFee,
  });
  return;
});

router.get("/profile/orders", requireUser, async (req, res) => {
  const user = { id: req.authUser!.id };

  const admin = storeDb(req);
  const { data: orders, error } = await admin
    .from("orders")
    .select("*, order_items(*)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return res.json(orders ?? []);
});

router.get("/profile/orders/:id", requireUser, async (req, res) => {
  const user = { id: req.authUser!.id };
  const admin = storeDb(req);
  const id = param(req, "id");

  // Fetch order — support full UUID (36 chars) or short ID (prefix match)
  let orderQuery = admin
    .from("orders")
    .select("id, status, customer_name, customer_phone, delivery_address, total_azn, discount_azn, subtotal_azn, delivery_fee_azn, created_at, user_id");

  if (id.length === 36) {
    orderQuery = orderQuery.eq("id", id);
  } else {
    orderQuery = orderQuery.like("id", `${id}%`);
  }

  const { data: order } = await orderQuery.maybeSingle();

  // Return 404 for both not-found and ownership mismatch (prevent enumeration)
  if (!order || order.user_id !== user.id) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  // Fetch order items
  const { data: items } = await admin
    .from("order_items")
    .select("id, product_id, quantity, product_price_snapshot, product_title_snapshot")
    .eq("order_id", order.id);

  // Fetch status history sorted by changed_at ASC
  const { data: history } = await (admin as any)
    .from("order_status_history")
    .select("id, old_status, new_status, changed_at, changed_by")
    .eq("order_id", order.id)
    .order("changed_at", { ascending: true });

  // Compute line_total for each item
  const order_items = (items ?? []).map((item: any) => ({
    id: item.id,
    product_id: item.product_id,
    quantity: item.quantity,
    product_price_snapshot: item.product_price_snapshot,
    product_title_snapshot: item.product_title_snapshot,
    line_total: item.quantity * item.product_price_snapshot,
  }));

  res.json({
    id: order.id,
    status: order.status,
    customer_name: order.customer_name,
    customer_phone: order.customer_phone,
    delivery_address: order.delivery_address,
    total_azn: order.total_azn,
    discount_azn: order.discount_azn,
    subtotal_azn: order.subtotal_azn,
    delivery_fee_azn: order.delivery_fee_azn,
    created_at: order.created_at,
    order_items,
    status_history: history ?? [],
  });
  return;
});

router.get("/orders/:id", requireUser, async (req, res) => {
  const user = { id: req.authUser!.id };

  const admin = storeDb(req);
  const orderId = param(req, "id");
  const { data: order } = await admin
    .from("orders")
    .select("*, order_items(*)")
    .eq("id", orderId)
    .single();

  if (!order) return res.status(404).json({ error: "Not found" });

  if (order.user_id !== user.id) {
    const { data: profile } = await admin.from("users").select("role").eq("id", user.id).single();
    if (profile?.role !== "admin") return res.status(403).json({ error: "Forbidden" });
  }

  return res.json(order);
});

export default router;
