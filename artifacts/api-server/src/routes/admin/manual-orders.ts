import { Router, type Request, type Response } from "express";
import { CreateManualOrderBody } from "@workspace/api-zod";
import type { Json } from "@workspace/supabase-types";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { quoteOrder, type OrderDb, type OrderItemInput, type QuotedOrderItem } from "../../services/order-quote";
import { priceLines } from "../../services/order-lines-price";
import { shortLines } from "../../services/order-short-lines";
import { idForAttempt, isDuplicateOf, readIdempotencyKey } from "../../lib/idempotency";
import { isValidTypedPhone, normalizePhone } from "../../lib/otp";
import { queueNotification } from "../../lib/notifications";
import { writeAudit } from "../../lib/audit";
import { isStErrorCode, sendDbError } from "../../lib/db-error";
import type { DbHandle } from "../../lib/store-db";
import { storeIdOf } from "../../lib/store-scope";
import { addressArg } from "../../lib/address-details";
import { isDeliveryTimeOk, isDeliveryWindowOk, scheduleArg } from "../../lib/delivery-time";

// S9 (rules §4, design note s9-manual-orders §3): staff type a phone or WhatsApp order. Priced like checkout with the
// current list prices and the store's fee rule or the chosen delivery method (S10) (no coupon), placed by place_manual_order in one transaction that holds
// the stock. The customer gets the same order message as checkout sends.
const router = Router();

type Replay = { kind: "none" } | { kind: "replay"; body: Record<string, unknown> } | { kind: "conflict" };
const cents = (n: number) => Math.round(n * 100);

/**
 * A retry with the same Idempotency-Key finds the first order and answers it again, even when prices or stock moved
 * since (the first try already placed it). The key is per staff member, so another member's order is a conflict.
 */
async function findReplay(db: DbHandle, orderId: string, actorId: string): Promise<Replay> {
  const { data, error } = await db
    .from("orders")
    .select("id, entered_by, total_azn, delivery_fee_azn, user_id")
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { kind: "none" };
  if (data.entered_by !== actorId) return { kind: "conflict" };
  return {
    kind: "replay",
    body: {
      order_id: data.id,
      total: Number(data.total_azn),
      delivery_fee: data.delivery_fee_azn === null ? null : Number(data.delivery_fee_azn),
      customer_linked: data.user_id !== null,
      replayed: true,
    },
  };
}

/** The store's one customer account with this phone, if there is exactly one (rules §4: link, never create). */
async function customerByPhone(db: DbHandle, phone: string): Promise<string | null> {
  const { data, error } = await db
    .from("users")
    .select("id")
    .eq("phone", normalizePhone(phone))
    .eq("role", "customer")
    .limit(2);
  if (error || !data || data.length !== 1) return null;
  return data[0]!.id;
}

/** 409 naming every short line, so staff can tell the customer which goods are short. */
async function sendShort(db: OrderDb, res: Response, wanted: OrderItemInput[]): Promise<void> {
  const priced = await priceLines(db, wanted);
  const items = priced.ok
    ? await shortLines(db, priced.items.map((i) => ({
        variant_id: i.variant_id,
        quantity: i.quantity,
        title: i.sku_snapshot ? `${i.product_title_snapshot} (${i.sku_snapshot})` : i.product_title_snapshot,
      })))
    : [];
  res.status(409).json({ error: "insufficient_available_stock", code: "ST014", items });
}

router.post("/admin/orders/manual", requireTeam, guard("POST /admin/orders/manual"), async (req: Request, res: Response): Promise<void> => {
  const idem = readIdempotencyKey(req);
  if (!idem.ok) {
    res.status(idem.status).json(idem.body);
    return;
  }
  const parsed = CreateManualOrderBody.safeParse(req.body);
  if (!parsed.success || parsed.data.items.some((i) => !Number.isInteger(i.quantity)) || !isDeliveryTimeOk(parsed.data.delivery_time)) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  if (!isDeliveryWindowOk(parsed.data.delivery_window)) {
    res.status(400).json({ error: "invalid_delivery_window" });
    return;
  }
  const body = parsed.data;
  if (!isValidTypedPhone(body.customer_phone)) {
    res.status(400).json({ error: "invalid_phone" });
    return;
  }
  const db = req.admin!;
  const actorId = req.user!.id;

  const orderId = idem.key ? idForAttempt("manual_order", storeIdOf(req), actorId, idem.key) : crypto.randomUUID();
  if (idem.key) {
    const prior = await findReplay(db, orderId, actorId);
    if (prior.kind !== "none") {
      res.status(prior.kind === "replay" ? 201 : 409).json(prior.kind === "replay" ? prior.body : { error: "idempotency_conflict" });
      return;
    }
  }

  const quoted = await quoteOrder(db, {
    items: body.items as OrderItemInput[],
    couponCode: null,
    displayedTotal: body.displayed_total,
    displayedDeliveryFee: body.displayed_delivery_fee ?? undefined,
    city: body.city,
    deliveryMethodId: body.delivery_method_id,
  });
  if (!quoted.ok) {
    if (quoted.status === 400 && quoted.body.error === "Insufficient stock") {
      await sendShort(db, res, body.items as OrderItemInput[]);
      return;
    }
    res.status(quoted.status).json(quoted.body);
    return;
  }
  // Prices have 2 decimals; a float product (3 x 1.10) is rounded to the qəpik the database checks.
  const items: QuotedOrderItem[] = quoted.quote.items.map((i) => ({ ...i, line_total: cents(i.line_total) / 100 }));
  const subtotal = items.reduce((s, i) => s + cents(i.line_total), 0) / 100;
  const deliveryFee = quoted.quote.deliveryFee;
  const total = (cents(subtotal) + cents(deliveryFee ?? 0)) / 100;

  const delivery = quoted.quote.delivery;
  // #508: as at checkout, pickup needs no address; the order then carries the method's name in its place.
  const address = body.delivery_address?.trim() || (delivery?.isPickup ? delivery.methodName : "");
  if (!address) {
    res.status(400).json({ error: "address_required" });
    return;
  }
  const customerId = await customerByPhone(db, body.customer_phone);
  const args = {
    p_order_id: orderId,
    p_actor: actorId,
    p_source: body.source,
    p_user_id: customerId ?? undefined,
    p_customer_name: body.customer_name.trim(),
    p_customer_phone: body.customer_phone.trim(),
    p_delivery_address: address,
    p_notes: body.notes?.trim() || undefined,
    p_subtotal: subtotal,
    p_delivery_fee: deliveryFee ?? undefined,
    p_items: items as unknown as Json,
    // #505: a pin read from the customer's WhatsApp location, when staff pasted one.
    p_address: addressArg(body.address_details, null, body.delivery_location ? { ...body.delivery_location, source: "pin" } : null),
  };
  // S10: on a store with delivery methods the order also takes its city and method (the database prices the fee again).
  const { error } = delivery
    ? await db.rpc("place_manual_order_with_delivery", { ...args, p_city: delivery.city, p_method: delivery.methodId, p_schedule: scheduleArg(body.delivery_time) })
    : await db.rpc("place_manual_order", args);
  if (error) {
    if (idem.key && isDuplicateOf(error, "orders_pkey")) {
      const prior = await findReplay(db, orderId, actorId);
      if (prior.kind === "replay") {
        res.status(201).json(prior.body);
        return;
      }
      res.status(409).json({ error: "idempotency_conflict" });
      return;
    }
    if (isStErrorCode(error, "ST014")) {
      await sendShort(db, res, body.items as OrderItemInput[]);
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to place a manual order" });
    return;
  }

  // #614: record the agreed delivery window on the new phone/WhatsApp order (and in order_window_changes).
  if (body.delivery_window) {
    const { error: winErr } = await db.rpc("set_order_delivery_window", {
      p_order: orderId,
      p_actor: actorId,
      p_day: body.delivery_window.date,
      p_start: body.delivery_window.start ?? undefined,
      p_end: body.delivery_window.end ?? undefined,
    });
    if (winErr) {
      sendDbError(req, res, winErr, { logMessage: "Failed to save agreed delivery window on manual order" });
      return;
    }
  }

  writeAudit({
    admin: db,
    req,
    actorId,
    action: "create_manual_order",
    entityType: "order",
    entityId: orderId,
    details: { source: body.source, total, lines: items.length, customer_linked: customerId !== null },
  });
  queueNotification({
    userId: customerId ?? undefined,
    type: "order_confirmed",
    recipient: body.customer_phone.trim(),
    payload: {
      order_id: orderId,
      goods: subtotal,
      delivery_fee: deliveryFee,
      total,
      item_count: items.length,
      status: "confirmed",
    },
    storeId: storeIdOf(req),
  }).catch(() => {});

  res.status(201).json({ order_id: orderId, total, delivery_fee: deliveryFee, customer_linked: customerId !== null });
});

export default router;
