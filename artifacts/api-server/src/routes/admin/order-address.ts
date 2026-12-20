import { Router, type Request, type Response } from "express";
import { ChangeOrderAddressBody } from "@workspace/api-zod";
import type { Json } from "@workspace/supabase-types";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";

// #504 (spec 12.2 FR-21, audit AU-01): staff change the delivery address, details and pin until the order is shipped;
// after that the owner only, with a reason. The database keeps every change with its old and new values and leaves
// the customer's address book as it is.
const router = Router();

router.patch("/admin/orders/:id/address", requireTeam, guard("PATCH /admin/orders/:id/address"), async (req: Request, res: Response): Promise<void> => {
  const parsed = ChangeOrderAddressBody.safeParse(req.body);
  const body = parsed.success ? parsed.data : null;
  const pinHalf = body ? ("lat" in body.address) !== ("lng" in body.address)
    || (body.address.lat === null) !== (body.address.lng === null) : false;
  if (!body || Object.keys(body.address).length === 0 || pinHalf) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { data, error } = await req.admin!.rpc("change_order_address", {
    p_order: param(req, "id"),
    p_actor: req.user!.id,
    p_address: body.address as unknown as Json,
    p_reason: body.reason?.trim() || undefined,
  });
  if (error) {
    // A malformed id, or an order of another store, reads as not found.
    if (error.code === "22P02" || error.code === "42501") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to change the order address" });
    return;
  }
  const result = (data ?? {}) as { changed?: boolean; notify_courier?: boolean };
  res.json({ changed: result.changed === true, notify_courier: result.notify_courier === true });
});

export default router;
