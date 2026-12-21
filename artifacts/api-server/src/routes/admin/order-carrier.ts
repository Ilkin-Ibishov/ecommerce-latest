import { Router, type Request, type Response } from "express";
import { AssignOrderCarrierBody, SetOrderSelfDeliveredBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { shortOnHandItems } from "../../lib/order-stock-errors";
import { queueNotification } from "../../lib/notifications";
import { param } from "../../lib/param";

// #494 (spec FR-02, BR-11, BR-12): the owner or a seller carries an own-courier order themselves. assign_order_carrier
// takes a courier, the owner or a seller (while self-delivery is on); set_self_delivered hands over an order the owner
// or a seller carried and records how the customer paid, straight into the cash box or card money.
const router = Router();

/**
 * Whether the owner and sellers may carry orders: the owner's setting delivery_self_delivery when set; unset, on only
 * in a store with no courier (Q-10). The database decides (self_delivery_enabled). Sellers read it too.
 */
router.get("/admin/self-delivery", requireTeam, guard("GET /admin/self-delivery"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!.rpc("self_delivery_enabled", { p_store_id: req.admin!.storeId });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to read the self-delivery setting" });
    return;
  }
  res.json({ enabled: data === true });
});

async function tellCustomer(req: Request, orderId: string, status: string, oldStatus: string): Promise<void> {
  const { data: order } = await req.admin!.from("orders").select("customer_phone").eq("id", orderId).maybeSingle();
  if (order?.customer_phone) {
    queueNotification({
      type: "status_changed",
      recipient: order.customer_phone,
      payload: { order_id: orderId, status, old_status: oldStatus },
    }).catch(() => {});
  }
}

router.post("/admin/orders/:id/carrier", requireTeam, guard("POST /admin/orders/:id/carrier"), async (req: Request, res: Response): Promise<void> => {
  const parsed = AssignOrderCarrierBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const orderId = param(req, "id");
  const { data, error } = await req.admin!.rpc("assign_order_carrier", {
    p_order: orderId,
    p_carrier: parsed.data.carrier_id,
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
    sendDbError(req, res, error, { logMessage: "Failed to choose who carries the order" });
    return;
  }
  const result = (data ?? {}) as { old_status?: string; new_status?: string; old_carrier_id?: string | null; carrier_role?: string };
  writeAudit({
    admin: req.admin!,
    req,
    actorId: req.user!.id,
    action: "assign_order_carrier",
    entityType: "order",
    entityId: orderId,
    details: { carrier_id: parsed.data.carrier_id, carrier_role: result.carrier_role, old_carrier_id: result.old_carrier_id ?? null, old_status: result.old_status },
  });
  if (result.old_status === "phone_verified" || result.old_status === "preparing") {
    await tellCustomer(req, orderId, "ready_for_dispatch", result.old_status);
  }
  res.json({
    old_status: result.old_status ?? "",
    new_status: result.new_status ?? "ready_for_dispatch",
    carrier_id: parsed.data.carrier_id,
    carrier_role: result.carrier_role ?? "courier",
  });
});

router.post("/admin/orders/:id/self-delivered", requireTeam, guard("POST /admin/orders/:id/self-delivered"), async (req: Request, res: Response): Promise<void> => {
  const parsed = SetOrderSelfDeliveredBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const orderId = param(req, "id");
  const refused = parsed.data.refused_lines?.filter((l) => l.quantity > 0);
  const { error } = await req.admin!.rpc("set_self_delivered", {
    p_order: orderId,
    p_method: parsed.data.method,
    p_actor: req.user!.id,
    ...(refused && refused.length > 0 ? { p_refused: refused } : {}),
  });
  if (error) {
    if (error.code === "ST050" || error.code === "42501" || error.code === "22P02") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (error.code === "ST071") {
      res.status(400).json({ error: "invalid_refused_lines" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to hand over a self-delivered order" });
    return;
  }
  writeAudit({
    admin: req.admin!,
    req,
    actorId: req.user!.id,
    action: "update_order_status",
    entityType: "order",
    entityId: orderId,
    details: { old_status: "shipped", status: "delivered", by: "self_delivery", method: parsed.data.method, refused_lines: refused ?? [] },
  });
  await tellCustomer(req, orderId, "delivered", "shipped");
  res.json({ success: true });
});

export default router;
