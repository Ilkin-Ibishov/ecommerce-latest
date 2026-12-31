import { Router, type Request, type Response } from "express";
import { HandOrderToCarrierBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { queueNotification } from "../../lib/notifications";
import { param } from "../../lib/param";

// #495 (spec FR-03, BR-13): a Bolt, Wolt or post order goes on the way when the seller hands it to the service. The
// database checks the service name, the tracking number for post and that the order is paid in full by transfer.
const router = Router();

router.post("/admin/orders/:id/handoff", requireTeam, guard("POST /admin/orders/:id/handoff"), async (req: Request, res: Response): Promise<void> => {
  const parsed = HandOrderToCarrierBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const orderId = param(req, "id");
  const { carrier_name, tracking_ref, carrier_cost_azn } = parsed.data;
  const { data, error } = await req.admin!.rpc("hand_order_to_carrier", {
    p_order: orderId,
    p_actor: req.user!.id,
    ...(carrier_name !== undefined ? { p_carrier_name: carrier_name } : {}),
    ...(tracking_ref !== undefined ? { p_tracking_ref: tracking_ref } : {}),
    ...(carrier_cost_azn !== undefined ? { p_cost: carrier_cost_azn } : {}),
  });
  if (error) {
    if (error.code === "ST050" || error.code === "42501" || error.code === "22P02") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (error.code === "22023") {
      res.status(400).json({ error: "invalid_input" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to hand the order to its delivery service" });
    return;
  }
  const row = Array.isArray(data) ? data[0] : null;
  writeAudit({
    admin: req.admin!,
    req,
    actorId: req.user!.id,
    action: "update_order_status",
    entityType: "order",
    entityId: orderId,
    details: {
      old_status: row?.old_status ?? null,
      status: "shipped",
      by: "handoff",
      carrier_name: carrier_name ?? null,
      tracking_ref: tracking_ref ?? null,
      carrier_cost_azn: carrier_cost_azn ?? null,
    },
  });
  const { data: order } = await req.admin!.from("orders").select("customer_phone").eq("id", orderId).maybeSingle();
  if (order?.customer_phone) {
    queueNotification({
      storeId: req.admin!.storeId,
      type: "status_changed",
      recipient: order.customer_phone,
      payload: { order_id: orderId, status: "shipped", old_status: row?.old_status ?? "ready_for_dispatch" },
    }).catch(() => {});
  }
  res.json({ success: true });
});

export default router;
