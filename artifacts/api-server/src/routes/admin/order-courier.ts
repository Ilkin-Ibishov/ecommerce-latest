import { Router, type Request, type Response } from "express";
import { AssignOrderCourierBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { shortOnHandItems } from "../../lib/order-stock-errors";
import { queueNotification } from "../../lib/notifications";
import { param } from "../../lib/param";

// S10 (rules §1, §4; design note s10-delivery §3): the owner or a seller gives an order to a courier. On a
// phone_verified (or preparing) order assign_order_courier saves the courier and moves the order to ready_for_dispatch
// with its stock steps, in one transaction; on a ready_for_dispatch or delivery_failed order it changes the courier
// (#493). The couriers list feeds the select.
const router = Router();

const OPEN = ["ready_for_dispatch", "shipped", "delivery_failed"] as const;

router.get("/admin/couriers", requireTeam, guard("GET /admin/couriers"), async (req: Request, res: Response): Promise<void> => {
  const db = req.admin!;
  const { data: couriers, error } = await db.from("users").select("id, full_name, phone").eq("role", "courier").order("full_name");
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to list couriers" });
    return;
  }
  const ids = (couriers ?? []).map((c) => c.id);
  const counts = new Map<string, number>();
  if (ids.length > 0) {
    const { data: open, error: openErr } = await db.from("orders").select("courier_id").in("courier_id", ids).in("status", OPEN);
    if (openErr) {
      sendDbError(req, res, openErr, { logMessage: "Failed to count courier orders" });
      return;
    }
    for (const o of open ?? []) if (o.courier_id) counts.set(o.courier_id, (counts.get(o.courier_id) ?? 0) + 1);
  }
  res.json((couriers ?? []).map((c) => ({ id: c.id, name: c.full_name, phone: c.phone, open_orders: counts.get(c.id) ?? 0 })));
});

router.post("/admin/orders/:id/courier", requireTeam, guard("POST /admin/orders/:id/courier"), async (req: Request, res: Response): Promise<void> => {
  const parsed = AssignOrderCourierBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const db = req.admin!;
  const orderId = param(req, "id");
  const { data, error } = await db.rpc("assign_order_courier", {
    p_order: orderId,
    p_courier: parsed.data.courier_id,
    p_actor: req.user!.id,
  });
  if (error) {
    if (error.code === "ST070") {
      res.status(409).json({ error: "short_on_hand", code: "ST070", items: shortOnHandItems(error.details) });
      return;
    }
    if (error.code === "42501" || error.code === "22P02") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to assign courier" });
    return;
  }
  const result = (data ?? {}) as { old_status?: string; new_status?: string; old_courier_id?: string | null; courier_id?: string };
  writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: "assign_order_courier",
    entityType: "order",
    entityId: orderId,
    details: { courier_id: parsed.data.courier_id, old_courier_id: result.old_courier_id ?? null, old_status: result.old_status },
  });
  if (result.old_status === "phone_verified" || result.old_status === "preparing") {
    const { data: order } = await db.from("orders").select("customer_phone").eq("id", orderId).maybeSingle();
    if (order?.customer_phone) {
      queueNotification({
        type: "status_changed",
        recipient: order.customer_phone,
        payload: { order_id: orderId, status: "ready_for_dispatch", old_status: result.old_status },
      }).catch(() => {});
    }
  }
  res.json({ old_status: result.old_status ?? "", new_status: result.new_status ?? "ready_for_dispatch", courier_id: parsed.data.courier_id });
});

export default router;
