import type { z } from "zod";
import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { validate } from "../../middlewares/validate";
import { getControlPlaneSupabase } from "../../lib/control-plane-supabase";
import { validatePlanEdit, type PlanRecord } from "../../lib/platform/plans";
import { writePlatformAudit } from "../../lib/platform/audit";
import { router, EditPlanSchema } from "./plans-shared";

// ---------------------------------------------------------------------------
// PATCH /platform/plans/:id — edit plan (R13.5, R13.3, R13.4, R13.10)
// ---------------------------------------------------------------------------
router.patch(
  "/platform/plans/:id",
  requireSuperAdmin,
  validate(EditPlanSchema),
  async (req, res): Promise<void> => {
    const planId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const body = req.validatedBody as z.infer<typeof EditPlanSchema>;
    const cp = getControlPlaneSupabase();

    // Fetch the current plan
    const { data: currentPlan, error: fetchCurrentError } = await cp
      .from("subscription_plans")
      .select("id, name, name_normalized, price, billing_interval, feature_flags, quota_limits, archived")
      .eq("id", planId)
      .single();

    if (fetchCurrentError || !currentPlan) {
      res.status(404).json({ error: "Plan not found" });
      return;
    }

    // Fetch all plans for collision check
    const { data: allPlans, error: fetchAllError } = await cp
      .from("subscription_plans")
      .select("id, name, name_normalized, price, billing_interval, feature_flags, quota_limits, archived");

    if (fetchAllError) {
      req.log?.error?.({ err: fetchAllError }, "failed to fetch plans for edit collision check");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    const planRecords: PlanRecord[] = (allPlans ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      name_normalized: p.name_normalized,
      price: Number(p.price),
      billing_interval: p.billing_interval as "monthly" | "yearly",
      feature_flags: (p.feature_flags ?? {}) as Record<string, boolean>,
      quota_limits: (p.quota_limits ?? {}) as Record<string, number>,
      archived: p.archived,
    }));

    const currentRecord: PlanRecord = {
      id: currentPlan.id,
      name: currentPlan.name,
      name_normalized: currentPlan.name_normalized,
      price: Number(currentPlan.price),
      billing_interval: currentPlan.billing_interval as "monthly" | "yearly",
      feature_flags: (currentPlan.feature_flags ?? {}) as Record<string, boolean>,
      quota_limits: (currentPlan.quota_limits ?? {}) as Record<string, number>,
      archived: currentPlan.archived,
    };

    const validation = validatePlanEdit(body, currentRecord, planRecords);

    if (!validation.valid) {
      res.status(validation.httpStatus).json({ error: validation.errors.join("; ") });
      return;
    }

    // Build the update payload (only provided fields)
    const updatePayload: {
      name?: string;
      name_normalized?: string;
      price?: number;
      billing_interval?: "monthly" | "yearly";
      feature_flags?: Record<string, boolean>;
      quota_limits?: Record<string, number>;
    } = {};
    if (body.name !== undefined) {
      updatePayload.name = body.name.trim();
      updatePayload.name_normalized = body.name.trim().toLowerCase();
    }
    if (body.price !== undefined) {
      updatePayload.price = body.price;
    }
    if (body.billing_interval !== undefined) {
      updatePayload.billing_interval = body.billing_interval;
    }
    if (body.feature_flags !== undefined) {
      updatePayload.feature_flags = body.feature_flags;
    }
    if (body.quota_limits !== undefined) {
      updatePayload.quota_limits = body.quota_limits;
    }

    const { data: updated, error: updateError } = await cp
      .from("subscription_plans")
      .update(updatePayload)
      .eq("id", planId)
      .select("*")
      .single();

    if (updateError || !updated) {
      req.log?.error?.({ err: updateError }, "plan update failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    // Audit the edit (R13.10)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "edit_plan",
      entity: "plan",
      entityId: planId,
      changes: {
        ...updatePayload,
        timestamp: new Date().toISOString(),
      },
    });

    res.json({ data: updated });
  },
);
