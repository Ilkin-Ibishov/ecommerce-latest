/** GET /api/admin/trial: the store's free-trial state (design note seller-trial-tracking). */
import { Router, type IRouter } from "express";
import type { Request, Response } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { storeIdOf } from "../../lib/store-scope";
import { trialInfo } from "../../lib/trial";
import { sendInternalError } from "../../lib/db-error";

const router: IRouter = Router();

router.get("/admin/trial", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!
    .from("stores")
    .select("trial_ends_at, trial_expired_at")
    .eq("id", storeIdOf(req))
    .maybeSingle();
  if (error) {
    sendInternalError(req, res, { err: error }, "admin trial: failed to read store");
    return;
  }
  res.json({ data: trialInfo(data ?? { trial_ends_at: null, trial_expired_at: null }, new Date()) });
});

export default router;
