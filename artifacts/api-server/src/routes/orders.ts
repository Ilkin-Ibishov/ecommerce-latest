import { Router } from "express";
import { captureServerEvent } from "../lib/posthog";
import type { z } from "zod";
import { storeDb } from "../lib/store-db";
import { requireUser } from "../middlewares/requireUser";
import { validate } from "../middlewares/validate";
import { platformStatus } from "../middlewares/platformStatus";
import { placeOrder, resolveVerifiedUserPhone } from "../lib/place-order";
import { orderRateLimit } from "../middlewares/rateLimits";
import { quoteOrder, type OrderItemInput } from "../services/order-quote";
import { wrapOrderItem } from "../services/recipient-wrap";
import { OrderBodySchema } from "./admin/schemas";
import { param } from "../lib/param";
import { idForAttempt, readIdempotencyKey } from "../lib/idempotency";
import { findOrderReplay } from "../lib/order-replay";
import { sendDbError } from "../lib/db-error";
import { addressDetailsOf } from "../lib/address-details";
import { recipientArg } from "../lib/order-recipient";
import { loadOrderNumber } from "../lib/order-number";
import { uuidPrefixRange } from "@workspace/common";
import { DELIVERY_TIME_REQUIRED, isDeliveryTimeOk, lacksDeliveryTime, loadOrderSchedule, scheduleOf } from "../lib/delivery-time";

const router = Router();

const ORDER_UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ORDER_SHORT_ID_RE = /^[0-9a-f]{8}$/i;

/** #649: the product's first picture (lowest sort_order), or null when it has none. */
function firstImageUrl(images: Array<{ url: string; sort_order: number | null }> | null | undefined): string | null {
  if (!Array.isArray(images) || images.length === 0) return null;
  const first = [...images].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))[0];
  return first?.url || null;
}

router.post("/orders", platformStatus("order_submit"), requireUser, orderRateLimit, validate(OrderBodySchema), async (req, res) => {
  const user = { id: req.authUser!.id };
  const idem = readIdempotencyKey(req);
  if (!idem.ok) {
    res.status(idem.status).json(idem.body);
    return;
  }

  const {
    items,
    customer_name,
    delivery_address,
    address_details,
    customer_address_id,
    save_address,
    address_label,
    delivery_location,
    notes,
    coupon_code,
    displayed_total,
    displayed_delivery_fee,
    city,
    delivery_method_id,
    delivery_time,
    gift: giftBody,
  } = req.validatedBody as z.infer<typeof OrderBodySchema>;
  if (!isDeliveryTimeOk(delivery_time)) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  // #287: the database checks the store's gift switches in the same call as the order.
  const gift = giftBody ? recipientArg(giftBody) : null;
  if (gift && !gift.ok) {
    res.status(400).json(gift.body);
    return;
  }

  const admin = storeDb(req);
  // F-07 (#440): fail fast before quoting if the account lacks a verified users.phone.
  const phone = await resolveVerifiedUserPhone(admin, user.id);
  if (!phone.ok) {
    res.status(phone.status).json(phone.body);
    return;
  }
  const verifiedPhone = phone.phone;

  // #913: the gift's packaging, one of the shop's choices as they stand now.
  const wrapItem = gift && giftBody?.wrap_variant_id ? await wrapOrderItem(admin, giftBody.wrap_variant_id) : null;
  if (gift && giftBody?.wrap_variant_id && !wrapItem) {
    res.status(409).json({ error: "wrap_unavailable" });
    return;
  }

  const quoted = await quoteOrder(admin, {
    items: items as OrderItemInput[],
    wrapItem,
    couponCode: coupon_code,
    displayedTotal: displayed_total,
    displayedDeliveryFee: displayed_delivery_fee,
    city,
    deliveryMethodId: delivery_method_id,
  });
  if (!quoted.ok) {
    res.status(quoted.status).json(quoted.body);
    return;
  }
  const { subtotal, discount: discountAmount, deliveryFee, netGoods, total: totalAzn, couponId, items: orderItems, delivery } = quoted.quote;
  if (lacksDeliveryTime(delivery, delivery_time)) {
    res.status(400).json(DELIVERY_TIME_REQUIRED);
    return;
  }
  // #508: pickup needs no address; the order then carries the method's name where an address would be.
  const isPickup = delivery?.isPickup === true;
  const deliveryAddress = delivery_address?.trim() || (isPickup ? delivery!.methodName : "");
  if (!deliveryAddress) {
    res.status(400).json({ error: "address_required" });
    return;
  }

  // A retried attempt (same Idempotency-Key) gets the first attempt's order back instead of a second order (AR-13).
  const orderId = idem.key
    ? idForAttempt("order", req.store?.id ?? "", user.id, idem.key)
    : crypto.randomUUID();
  if (idem.key) {
    const prior = await findOrderReplay(admin, orderId, user.id, totalAzn);
    if (prior.kind === "replay") {
      res.status(201).json(prior.body);
      return;
    }
    if (prior.kind === "conflict") {
      res.status(409).json(prior.body);
      return;
    }
  }

  // One database transaction: stock, order, items, history and coupon redemption (see lib/place-order.ts).
  const placed = await placeOrder(
    admin,
    {
      orderId,
      userId: user.id,
      customerName: customer_name,
      customerPhone: verifiedPhone,
      deliveryAddress,
      addressDetails: isPickup ? null : address_details,
      addressBook: isPickup ? null : { customerAddressId: customer_address_id ?? null, save: save_address ?? false, label: address_label ?? null, gift: Boolean(gift) },
      location: isPickup ? null : delivery_location ?? null,
      notes: notes ?? null,
      subtotal,
      discount: discountAmount,
      deliveryFee,
      total: totalAzn,
      couponId,
      items: orderItems,
      delivery,
      deliveryTime: delivery_time ?? null,
      gift: gift?.ok ? gift.gift : null,
    },
  );
  if (!placed.ok) {
    // Only check for a concurrent Idempotency-Key winner on ambiguity (5xx / 409 conflict), not deterministic 400/429 rejections.
    const prior = idem.key && (placed.status >= 500 || placed.status === 409)
      ? await findOrderReplay(admin, orderId, user.id, totalAzn)
      : { kind: "none" as const };
    if (prior.kind === "replay") {
      res.status(201).json(prior.body);
      return;
    }
    res.status(placed.status).json(placed.body);
    return;
  }
  const order = { id: orderId };

  // #615 Part A: no customer WhatsApp message on order creation (only on `shipped`).

  req.log.info({ event: "order_created", store_id: req.store?.id, order_id: order.id, total_azn: totalAzn, item_count: orderItems.length }, "order_created");
  captureServerEvent({
    distinctId: user.id,
    event: "order_created",
    storeId: req.store?.id,
    properties: { order_id: order.id, channel: "storefront", item_count: orderItems.length, total_amount: totalAzn },
  });
  const [schedule, orderNumber] = await Promise.all([loadOrderSchedule(admin, order.id), loadOrderNumber(admin, order.id)]);
  res.status(201).json({
    success: true,
    orderId: order.id,
    // #715: the store's running number ("#1001") the success page shows.
    order_number: orderNumber,
    total: totalAzn,
    delivery_fee: deliveryFee,
    customer_phone: verifiedPhone,
    // #506: the dates the order was saved with, so the page shows those and not its own guess.
    ...schedule,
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

  // Fetch order — support full UUID or the short ID (first 8 hex digits) that the shop's links carry
  let orderQuery = admin
    .from("orders")
    .select("id, order_number, status, customer_name, customer_phone, delivery_address, building, entrance, floor, apartment, landmark, notes, total_azn, discount_azn, subtotal_azn, delivery_fee_azn, created_at, user_id, is_pickup, delivery_method_name, promised_from, promised_to, delivery_time_choice, delivery_slot_start, delivery_slot_end")
    .eq("user_id", user.id);

  if (ORDER_UUID_RE.test(id)) {
    orderQuery = orderQuery.eq("id", id);
  } else if (ORDER_SHORT_ID_RE.test(id)) {
    const { from, to } = uuidPrefixRange(id);
    orderQuery = orderQuery.gte("id", from).lte("id", to);
  } else {
    res.status(404).json({ error: "Not found" });
    return;
  }

  const { data: order, error: orderError } = await orderQuery.maybeSingle();
  if (orderError) {
    sendDbError(req, res, orderError, { logMessage: "Failed to load the order for tracking" });
    return;
  }

  // Return 404 for both not-found and ownership mismatch (prevent enumeration)
  if (!order || order.user_id !== user.id) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  // Fetch order items
  const { data: items, error: itemsError } = await admin
    .from("order_items")
    // #649: the product's live slug and pictures, so each line can show a thumbnail and link to its page.
    .select("id, product_id, quantity, product_price_snapshot, product_title_snapshot, variant_title_snapshot, line_total, products(slug, status, product_images(url, sort_order))")
    .eq("order_id", order.id);

  // Fetch status history sorted by changed_at ASC
  const { data: history, error: historyError } = await (admin as any)
    .from("order_status_history")
    .select("id, old_status, new_status, changed_at, changed_by")
    .eq("order_id", order.id)
    .order("changed_at", { ascending: true });

  // #833: gift payer so the tracking page knows whether the sender prepaid or the recipient pays on delivery.
  const { data: recipient, error: recipientError } = await admin
    .from("order_recipients")
    .select("payer")
    .eq("order_id", order.id)
    .maybeSingle();

  const detailError = itemsError ?? historyError ?? recipientError;
  if (detailError) {
    sendDbError(req, res, detailError, { logMessage: "Failed to load the order details for tracking" });
    return;
  }

  // Title, variant and price are the snapshots the customer paid for; slug and image are read live (#649).
  const order_items = (items ?? []).map((item: any) => ({
    id: item.id,
    product_id: item.product_id,
    quantity: item.quantity,
    product_price_snapshot: item.product_price_snapshot,
    product_title_snapshot: item.product_title_snapshot,
    variant_title_snapshot: item.variant_title_snapshot ?? null,
    line_total: item.line_total ?? item.quantity * item.product_price_snapshot,
    // #658: a product no longer on sale keeps its title and picture but gets no link, as a deleted one.
    product_slug: item.products && (item.products.status ?? "active") === "active" ? item.products.slug ?? null : null,
    image_url: firstImageUrl(item.products?.product_images),
  }));

  res.json({
    id: order.id,
    order_number: order.order_number,
    status: order.status,
    customer_name: order.customer_name,
    customer_phone: order.customer_phone,
    delivery_address: order.delivery_address,
    address_details: addressDetailsOf(order),
    notes: order.notes ?? null,
    total_azn: order.total_azn,
    discount_azn: order.discount_azn,
    subtotal_azn: order.subtotal_azn,
    delivery_fee_azn: order.delivery_fee_azn,
    created_at: order.created_at,
    // #493: the tracking page shows a pickup order without a shipped step.
    is_pickup: order.is_pickup === true,
    // #506, #508: how and when the customer gets the order.
    delivery_method_name: order.delivery_method_name ?? null,
    gift_payer: (recipient as { payer?: "sender" | "recipient" } | null)?.payer ?? null,
    ...scheduleOf(order),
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
