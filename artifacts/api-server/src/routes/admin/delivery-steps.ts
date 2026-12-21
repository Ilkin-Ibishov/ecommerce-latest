import { Router, type Request, type Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";

// #493 (spec §4.2): whether the store uses the preparing step. Sellers read it too, because they move orders into it;
// the full settings list stays the owner's.
const router = Router();

router.get("/admin/preparing-step", requireTeam, guard("GET /admin/preparing-step"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!.from("store_settings").select("value").eq("key", "delivery_preparing_step").maybeSingle();
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to read the preparing-step setting" });
    return;
  }
  res.json({ enabled: data?.value === "true" });
});

export default router;
