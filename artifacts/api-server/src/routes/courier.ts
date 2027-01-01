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
import { recordDeliveryAttempt } from "../lib/delivery-attempts";
import { registerCourierOrdersListRoutes } from "./courier-orders-list";

// S10: the courier's own deliveries (the list in courier-orders-list.ts, #914). The database refuses any order that is
// not theirs.
const router: IRouter = Router();

registerCourierOrdersListRoutes(router);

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
