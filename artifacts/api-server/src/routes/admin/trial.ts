/** GET /api/admin/trial: the store's free-trial state (design note seller-trial-tracking). */
import { Router, type IRouter } from "express";
import type { Request, Response } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { storeIdOf } from "../../lib/store-scope";
import { trialInfo } from "../../lib/trial";
import { sendInternalError } from "../../lib/db-error";
import { loadStorePlan } from "../../lib/platform/plan-io";

const router: IRouter = Router();

router.get("/admin/trial", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  // stores is a platform table, not store-scoped, so it is read through the platform helper (S15).
  try {
    const rec = await loadStorePlan(storeIdOf(req));
    const row = rec?.store ?? { trial_ends_at: null, trial_expired_at: null };
    res.json({ data: trialInfo(row, new Date()) });
  } catch (err) {
    sendInternalError(req, res, { err }, "admin trial: failed to read store");
  }
});

export default router;
