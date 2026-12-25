import { Router, type Request, type Response } from "express";
import { ReassignCourierOrdersBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";

// #498 (AU-04, FR-24): when a courier cannot come, the owner or a seller moves that person's orders to someone else
// (another courier, a seller or the owner) in one step. Ready orders move for both; an order on its way moves only by
// the owner, with a reason. The database checks each move and writes it to the audit log on the order.
const router = Router();

router.get("/admin/couriers/:id/orders", requireTeam, guard("GET /admin/couriers/:id/orders"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!
    .from("orders")
    .select("id, order_number, status, customer_name, city, delivery_address, total_azn, created_at")
    .eq("carrier_user_id", param(req, "id"))
    .in("status", ["ready_for_dispatch", "shipped"])
    .order("created_at");
  if (error) {
    if (error.code === "22P02") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to list a courier's orders" });
    return;
  }
  res.json((data ?? []).map((o) => ({ ...o, total_azn: Number(o.total_azn) })));
});

router.post("/admin/couriers/:id/reassign", requireTeam, guard("POST /admin/couriers/:id/reassign"), async (req: Request, res: Response): Promise<void> => {
  const parsed = ReassignCourierOrdersBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { to_user_id, order_ids, reason } = parsed.data;
  const { data, error } = await req.admin!.rpc("reassign_courier_orders", {
    p_from: param(req, "id"),
    p_to: to_user_id,
    p_actor: req.user!.id,
    ...(order_ids !== undefined ? { p_orders: order_ids } : {}),
    ...(reason !== undefined && reason.trim() !== "" ? { p_reason: reason.trim() } : {}),
  });
  if (error) {
    if (error.code === "ST050" || error.code === "42501" || error.code === "22P02") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to move a courier's orders" });
    return;
  }
  const result = (data ?? {}) as { moved?: number; order_ids?: string[] };
  res.json({ moved: result.moved ?? 0, order_ids: result.order_ids ?? [] });
});

export default router;
