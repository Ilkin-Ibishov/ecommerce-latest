import { Router, type Request, type Response } from "express";
import { SetOrderDeliveryWindowBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { isDeliveryWindowOk } from "../../lib/delivery-time";

// #614: staff set or change an order's agreed delivery (or pickup) window (day + optional from/to hours).
// Editable until shipped for delivery orders, and until delivered for pickup orders.
const router = Router();

router.patch(
  "/admin/orders/:id/delivery-window",
  requireTeam,
  guard("PATCH /admin/orders/:id/delivery-window"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = SetOrderDeliveryWindowBody.safeParse(req.body);
    if (!parsed.success || !isDeliveryWindowOk(parsed.data)) {
      res.status(400).json({ error: "invalid_delivery_window" });
      return;
    }
    const { date, start, end } = parsed.data;
    const { data, error } = await req.admin!.rpc("set_order_delivery_window", {
      p_order: param(req, "id"),
      p_actor: req.user!.id,
      p_day: date,
      p_start: start ?? undefined,
      p_end: end ?? undefined,
    });
    if (error) {
      if (error.code === "22P02" || error.code === "42501") {
        res.status(404).json({ error: "not_found" });
        return;
      }
      sendDbError(req, res, error, { logMessage: "Failed to set order delivery window" });
      return;
    }
    res.json(data);
  },
);

export default router;
