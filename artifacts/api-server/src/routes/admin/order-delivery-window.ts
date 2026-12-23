import { Router, type Request, type Response } from "express";
import { SetOrderDeliveryWindowBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { isDeliveryWindowOk, setDeliveryWindow } from "../../lib/delivery-time";

// #614: staff set or change an order's agreed delivery (or pickup) window (day + optional from/to hours).
// Editable until shipped for delivery orders, and until delivered for pickup orders.
const router = Router();

// The window's change history with who made each change. Names are read here, not in the browser: a team member
// may read only their own users row, so a client-side lookup would show everyone else as unknown.
router.get(
  "/admin/orders/:id/delivery-window/history",
  requireTeam,
  guard("GET /admin/orders/:id/delivery-window/history"),
  async (req: Request, res: Response): Promise<void> => {
    const db = req.admin!;
    const { data, error } = await db
      .from("order_window_changes")
      .select("id, changed_by, old_value, new_value, changed_at")
      .eq("order_id", param(req, "id"))
      .order("changed_at", { ascending: false });
    if (error) {
      if (error.code === "22P02") {
        res.status(404).json({ error: "not_found" });
        return;
      }
      sendDbError(req, res, error, { logMessage: "Failed to read the delivery window history" });
      return;
    }
    const rows = data ?? [];
    const actorIds = [...new Set(rows.map((r) => r.changed_by).filter((v): v is string => Boolean(v)))];
    const names = new Map<string, string>();
    if (actorIds.length > 0) {
      const { data: users, error: uErr } = await db.from("users").select("id, full_name").in("id", actorIds);
      if (uErr) {
        sendDbError(req, res, uErr, { logMessage: "Failed to read the names of staff in the delivery window history" });
        return;
      }
      for (const u of users ?? []) if (u.full_name) names.set(u.id, u.full_name);
    }
    res.json({
      items: rows.map((r) => ({ ...r, changed_by_name: r.changed_by ? (names.get(r.changed_by) ?? null) : null })),
    });
  },
);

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
    const { data, error } = await setDeliveryWindow(req.admin!, param(req, "id"), req.user!.id, parsed.data);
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
