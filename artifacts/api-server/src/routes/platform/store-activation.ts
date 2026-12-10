/**
 * POST /api/platform/store-activation/:id: runs the provisioning steps for a shared-DB store
 * (design note multi-tenancy-t4-t5 §3). Super admin only. Without MULTI_TENANT_ACTIVATION=1 only the
 * seed and domain checks run, so no login is created and no second store opens before T2/T3 pass.
 */
import { Router, type IRouter } from "express";
import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { runProvisioning } from "../../lib/platform/provision";
import { buildSteps } from "../../lib/platform/provision-steps";
import { param } from "../../lib/param";
import { config } from "../../lib/config";

const router: IRouter = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.post("/platform/store-activation/:id", requireSuperAdmin, async (req, res): Promise<void> => {
  const id = param(req, "id");
  if (!UUID.test(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const result = await runProvisioning(buildSteps(id), { activationEnabled: config.multiTenantActivation });
  res.status(result.failed ? 409 : 200).json(result);
});

export default router;
