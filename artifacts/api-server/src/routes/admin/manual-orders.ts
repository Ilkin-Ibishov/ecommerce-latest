import { Router, type Request, type Response } from "express";
import { CreateManualOrderBody } from "@workspace/api-zod";
import type { Json } from "@workspace/supabase-types";
import { requireStaffOrAdmin } from "../../middlewares/requireStaffOrAdmin";
import { quoteOrder, type OrderItemInput } from "../../services/order-quote";
import { idForAttempt, isDuplicateOf, readIdempotencyKey } from "../../lib/idempotency";
import { normalizePhone } from "../../lib/otp";
import { queueNotification } from "../../lib/notifications";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import type { DbHandle } from "../../lib/store-db";
import { storeIdOf } from "../../lib/store-scope";

// S9 (rules §4, design note s9-manual-orders §3): staff type a phone or WhatsApp order. Priced like checkout with the
// current list prices and the store's fee rule (no coupon), placed by place_manual_order in one transaction that holds
// the stock. The customer gets the same order message as checkout sends.
const router = Router();

type Replay = { kind: "none" } | { kind: "replay"; body: Record<string, unknown> } | { kind: "conflict" };

/** A retry with the same Idempotency-Key finds the first order: same staff member and same total replay it. */
async function findReplay(db: DbHandle, orderId: string, actorId: string, total: number): Promise<Replay> {
  const { data, error } = await db
    .from("orders")
    .select("id, entered_by, total_azn, delivery_fee_azn, user_id")
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { kind: "none" };
  if (data.entered_by !== actorId || Number(data.total_azn) !== Number(total)) return { kind: "conflict" };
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

router.post("/admin/orders/manual", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const idem = readIdempotencyKey(req);
  if (!idem.ok) {
    res.status(idem.status).json(idem.body);
    return;
  }
  const parsed = CreateManualOrderBody.safeParse(req.body);
  if (!parsed.success || parsed.data.items.some((i) => !Number.isInteger(i.quantity))) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const body = parsed.data;
  const db = req.admin!;
  const actorId = req.user!.id;

  const quoted = await quoteOrder(db, {
    items: body.items as OrderItemInput[],
    couponCode: null,
    displayedTotal: body.displayed_total,
    displayedDeliveryFee: body.displayed_delivery_fee ?? undefined,
  });
  if (!quoted.ok) {
    const short = quoted.status === 400 && quoted.body.error === "Insufficient stock";
    res.status(short ? 409 : quoted.status).json(
      short ? { error: "insufficient_available_stock", product_id: quoted.body.product_id } : quoted.body,
    );
    return;
  }
  const { subtotal, deliveryFee, netGoods, total, items } = quoted.quote;

  const orderId = idem.key ? idForAttempt("manual_order", storeIdOf(req), actorId, idem.key) : crypto.randomUUID();
  if (idem.key) {
    const prior = await findReplay(db, orderId, actorId, total);
    if (prior.kind === "replay") {
      res.status(201).json(prior.body);
      return;
    }
    if (prior.kind === "conflict") {
      res.status(409).json({ error: "idempotency_conflict" });
      return;
    }
  }

  const customerId = await customerByPhone(db, body.customer_phone);
  const { error } = await db.rpc("place_manual_order", {
    p_order_id: orderId,
    p_actor: actorId,
    p_source: body.source,
    p_user_id: customerId ?? undefined,
    p_customer_name: body.customer_name.trim(),
    p_customer_phone: body.customer_phone.trim(),
    p_delivery_address: body.delivery_address.trim(),
    p_notes: body.notes?.trim() || undefined,
    p_subtotal: subtotal,
    p_delivery_fee: deliveryFee ?? undefined,
    p_items: items as unknown as Json,
  });
  if (error) {
    if (idem.key && isDuplicateOf(error, "orders_pkey")) {
      const prior = await findReplay(db, orderId, actorId, total);
      if (prior.kind === "replay") {
        res.status(201).json(prior.body);
        return;
      }
      res.status(409).json({ error: "idempotency_conflict" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to place a manual order" });
    return;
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
      goods: netGoods,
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
