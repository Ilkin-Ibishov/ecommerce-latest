/**
 * GET /api/admin/onboarding: the owner's first-steps checklist (issue #260, design note s15-plans-and-trial §8).
 * Read only; each step is worked out from what the store already has, nothing is stored.
 * Steps: a first product, a WhatsApp sender, delivery methods, and the store being live.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { storeIdOf } from "../../lib/store-scope";
import type { DbHandle } from "../../lib/store-db";
import { sendInternalError } from "../../lib/db-error";
import { planState } from "../../lib/platform/plan-state";
import { getMaskedState } from "../../lib/messaging-credentials";
import { countPlanUsage, loadStorePlan } from "../../lib/platform/plan-io";

const router: IRouter = Router();

export type StepStatus = "done" | "todo" | "not_available";

/** Why the store is not open yet: the owner can renew a paused plan; anything else only the platform can change. */
export type StepReason = "paused" | "platform";

export interface OnboardingInput {
  products: number;
  whatsappConfigured: boolean;
  hasDeliveryMethod: boolean;
  storeStatus: string | null;
  paused: boolean;
}

export async function hasActiveDeliveryMethod(db: DbHandle): Promise<boolean> {
  const { count, error } = await db
    .from("delivery_methods")
    .select("id", { count: "exact", head: true })
    .eq("is_active", true);
  if (error) throw error;
  return (count ?? 0) > 0;
}

export function onboardingSteps(input: OnboardingInput): Array<{ id: string; status: StepStatus; reason?: StepReason }> {
  const live = input.storeStatus === "active" && !input.paused;
  return [
    { id: "first_product", status: input.products > 0 ? "done" : "todo" },
    { id: "whatsapp_sender", status: input.whatsappConfigured ? "done" : "todo" },
    { id: "delivery_methods", status: input.hasDeliveryMethod ? "done" : "todo" },
    live
      ? { id: "store_live", status: "done" }
      : { id: "store_live", status: "todo", reason: input.storeStatus === "active" ? "paused" : "platform" },
  ];
}

router.get("/admin/onboarding", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const storeId = storeIdOf(req);
  try {
    const [products, whatsapp, hasDeliveryMethod, rec] = await Promise.all([
      countPlanUsage(storeId, "products"),
      getMaskedState(storeId),
      hasActiveDeliveryMethod(req.admin!),
      loadStorePlan(storeId),
    ]);
    const plan = planState(rec?.store ?? { trial_ends_at: null }, rec?.invoices ?? [], new Date());
    const steps = onboardingSteps({
      products,
      whatsappConfigured: whatsapp.configured,
      hasDeliveryMethod,
      storeStatus: rec?.store.status ?? null,
      paused: plan.state === "paused",
    });
    res.json({ data: { steps, done: steps.every((s) => s.status !== "todo") } });
  } catch (err) {
    sendInternalError(req, res, { err }, "admin onboarding: read failed");
  }
});

export default router;
