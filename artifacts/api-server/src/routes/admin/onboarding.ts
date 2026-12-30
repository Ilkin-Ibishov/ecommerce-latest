/**
 * GET /api/admin/onboarding: the owner's first-steps checklist (issue #260, design note s15-plans-and-trial §8).
 * Read only; each step is worked out from what the store already has, nothing is stored.
 * Steps: a first product, a WhatsApp sender, delivery methods, and the store being live.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { storeIdOf } from "../../lib/store-scope";
import { sendInternalError } from "../../lib/db-error";
import { loadOnboarding } from "../../lib/onboarding-checklist";

export { hasActiveDeliveryMethod, onboardingSteps } from "../../lib/onboarding-checklist";

const router: IRouter = Router();

router.get("/admin/onboarding", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    res.json(await loadOnboarding(req.admin!, storeIdOf(req)));
  } catch (err) {
    sendInternalError(req, res, { err }, "admin onboarding: read failed");
  }
});

export default router;
