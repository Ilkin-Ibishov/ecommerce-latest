import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod";
import { SetCourierOrderNoteBody, SetCourierOrderStatusBody } from "@workspace/api-zod";
import { requireCourier } from "../middlewares/requireCourier";
import { platformStatus } from "../middlewares/platformStatus";
import { writeAudit } from "../lib/audit";
import { sendDbError } from "../lib/db-error";
import { shortOnHandItems } from "../lib/order-stock-errors";
import { queueNotification } from "../lib/notifications";
import { param } from "../lib/param";
import { addressDetailsOf } from "../lib/address-details";
import { scheduleOf } from "../lib/delivery-time";
import { recordDeliveryAttempt } from "../lib/delivery-attempts";

// S10 (rules §1, roles-and-permissions §4): the courier's own deliveries. Open ones (ready, shipped, failed) and
// those finished in the last 24 hours; the customer's phone is shown only while the delivery is open. The amount to
// collect is the total minus transfers recorded on the order (S9). The database refuses any order that is not theirs.
const router: IRouter = Router();

const OPEN = ["ready_for_dispatch", "shipped", "delivery_failed"] as const;
const DONE = ["delivered", "refused_at_delivery", "cancelled"] as const;
const isOpen = (s: string): boolean => (OPEN as readonly string[]).includes(s);
const DAY_MS = 24 * 60 * 60 * 1000;
const cents = (n: number) => Math.round(n * 100);

router.get("/courier/orders", platformStatus("admin_read"), requireCourier, async (req: Request, res: Response): Promise<void> => {
  const db = req.admin!;
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const { data: orders, error } = await db
    .from("orders")
    .select("id, order_number, status, customer_name, customer_phone, delivery_address, building, entrance, floor, apartment, landmark, delivery_lat, delivery_lng, address_changed_at, city, delivery_method_name, promised_from, promised_to, delivery_time_choice, delivery_slot_start, delivery_slot_end, next_delivery_date, notes, courier_note, total_azn, created_at, updated_at, order_items(id, product_title_snapshot, variant_title_snapshot, quantity)")
    .eq("courier_id", req.user!.id)
    .or(`status.in.(${OPEN.join(",")}),and(status.in.(${DONE.join(",")}),updated_at.gte."${since}")`)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to list courier orders" });
    return;
  }
  const ids = (orders ?? []).map((o) => o.id);
  const paid = new Map<string, number>();
  if (ids.length > 0) {
    const { data: transfers, error: tErr } = await db.from("order_transfers").select("order_id, amount").in("order_id", ids).is("voided_at", null);
    if (tErr) {
      sendDbError(req, res, tErr, { logMessage: "Failed to read order transfers" });
      return;
    }
    for (const t of transfers ?? []) paid.set(t.order_id, (paid.get(t.order_id) ?? 0) + cents(Number(t.amount)));
  }
  // #287: who receives a gift and who the courier calls first, read only for the open deliveries.
  const openIds = (orders ?? []).filter((o) => isOpen(o.status)).map((o) => o.id);
  const gifts = new Map<string, { recipient_name: string; recipient_phone: string; call_first: string; hide_prices: boolean; payer: string }>();
  if (openIds.length > 0) {
    const { data: giftRows, error: gErr } = await db
      .from("order_recipients")
      .select("order_id, recipient_name, recipient_phone, call_first, hide_prices, payer")
      .in("order_id", openIds);
    if (gErr) {
      sendDbError(req, res, gErr, { logMessage: "Failed to read gift recipients" });
      return;
    }
    for (const { order_id, ...gift } of giftRows ?? []) gifts.set(order_id, gift);
  }
  const rows = (orders ?? []).map((o) => {
    const open = isOpen(o.status);
    const total = Number(o.total_azn);
    return {
      id: o.id,
      // #715: the store's running number, the one the courier says on the phone.
      order_number: o.order_number,
      status: o.status,
      customer_name: o.customer_name,
      customer_phone: open ? o.customer_phone : null,
      delivery_address: o.delivery_address,
      address_details: open ? addressDetailsOf(o) : null,
      // #503: the pin, like the details, only while the delivery is open (BR-19).
      location: open && o.delivery_lat !== null && o.delivery_lng !== null
        ? { lat: Number(o.delivery_lat), lng: Number(o.delivery_lng) }
        : null,
      // #504: when staff last changed the address, so the courier sees the change.
      address_changed_at: open ? o.address_changed_at : null,
      city: o.city,
      delivery_method_name: o.delivery_method_name,
      // #506, #508: when the customer expects it; next_delivery_date is the new day after a failed attempt (#496).
      ...scheduleOf(o),
      next_delivery_date: o.next_delivery_date ?? null,
      notes: o.notes,
      courier_note: o.courier_note,
      total,
      to_collect: Math.max(0, cents(total) - (paid.get(o.id) ?? 0)) / 100,
      gift: open ? gifts.get(o.id) ?? null : null,
      created_at: o.created_at,
      updated_at: o.updated_at,
      items: (o.order_items ?? []).map((i) => ({
        id: i.id,
        title: i.variant_title_snapshot && i.variant_title_snapshot !== i.product_title_snapshot
          ? `${i.product_title_snapshot} (${i.variant_title_snapshot})`
          : i.product_title_snapshot,
        quantity: i.quantity,
      })),
    };
  });
  rows.sort((a, b) => Number(!isOpen(a.status)) - Number(!isOpen(b.status)));
  res.json(rows);
});

router.post("/courier/orders/:id/status", platformStatus("admin_write"), requireCourier, async (req: Request, res: Response): Promise<void> => {
  const parsed = SetCourierOrderStatusBody.safeParse(req.body);
  if (!parsed.success || (parsed.data.refused_lines !== undefined && parsed.data.status !== "delivered")) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const db = req.admin!;
  const orderId = param(req, "id");
  const { data, error } = await db.rpc("courier_set_order_status", {
    p_order: orderId,
    p_courier: req.user!.id,
    p_status: parsed.data.status,
    p_refused: parsed.data.refused_lines ?? undefined,
  });
  if (error) {
    if (error.code === "ST070") {
      res.status(409).json({ error: "short_on_hand", code: "ST070", items: shortOnHandItems(error.details) });
      return;
    }
    if (error.code === "42501" || error.code === "22P02") {
      res.status(403).json({ error: "not_your_delivery", code: "DL030" });
      return;
    }
    if (error.code === "ST052") {
      res.status(409).json({ error: "invalid_status_transition" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Courier status change failed" });
    return;
  }
  const row = Array.isArray(data) ? data[0] : data;
  writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: "update_order_status",
    entityType: "order",
    entityId: orderId,
    details: { old_status: row?.old_status ?? null, status: parsed.data.status, by: "courier" },
  });
  // #615 Part A: customer receives only `shipped`.
  if (row && row.old_status !== parsed.data.status && parsed.data.status === "shipped") {
    const { data: order } = await db.from("orders").select("customer_phone").eq("id", orderId).maybeSingle();
    if (order?.customer_phone) {
      queueNotification({
        storeId: db.storeId,
        type: "status_changed",
        recipient: order.customer_phone,
        payload: { order_id: orderId, status: parsed.data.status, old_status: row.old_status },
      }).catch(() => {});
    }
  }
  res.json({ success: true });
});

// #496 (FR-05): the courier could not deliver; the database checks that the order is theirs and on its way.
router.post("/courier/orders/:id/attempts", platformStatus("admin_write"), requireCourier, async (req: Request, res: Response): Promise<void> => {
  await recordDeliveryAttempt(req, res, param(req, "id"), "courier");
});

router.patch("/courier/orders/:id/note", platformStatus("admin_write"), requireCourier, async (req: Request, res: Response): Promise<void> => {
  const parsed = SetCourierOrderNoteBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { error } = await req.admin!.rpc("set_order_courier_note", {
    p_order: param(req, "id"),
    p_courier: req.user!.id,
    p_note: parsed.data.note ?? "",
  });
  if (error) {
    if (error.code === "42501" || error.code === "22P02") {
      res.status(403).json({ error: "not_your_delivery", code: "DL030" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Courier note failed" });
    return;
  }
  res.json({ success: true });
});

// #504 (spec 12.2 FR-22, audit AU-02): "Pin is wrong": the courier of an open delivery saves where the customer really
// is. The database keeps the customer's original pin in the order's address history.
const CourierPinBody = z.object({
  lat: z.number().min(38.3).max(41.95),
  lng: z.number().min(44.7).max(50.9),
}).strict();

router.post("/courier/orders/:id/pin", platformStatus("admin_write"), requireCourier, async (req: Request, res: Response): Promise<void> => {
  const parsed = CourierPinBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { error } = await req.admin!.rpc("courier_fix_pin", {
    p_order: param(req, "id"),
    p_courier: req.user!.id,
    p_lat: parsed.data.lat,
    p_lng: parsed.data.lng,
  });
  if (error) {
    if (error.code === "42501" || error.code === "22P02") {
      res.status(403).json({ error: "not_your_delivery", code: "DL030" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Courier pin fix failed" });
    return;
  }
  res.json({ success: true });
});

export default router;
