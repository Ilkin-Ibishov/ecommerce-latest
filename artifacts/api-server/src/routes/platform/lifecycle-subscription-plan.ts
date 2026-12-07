import type { z } from "zod";
import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { validate } from "../../middlewares/validate";
import { getControlPlaneSupabase } from "../../lib/control-plane-supabase";
import { validateSubscriptionStatusUpdate } from "../../lib/platform/subscription";
import { canAssignPlan, type PlanRecord } from "../../lib/platform/plans";
import { writePlatformAudit } from "../../lib/platform/audit";
import { router, SubscriptionStatusUpdateSchema, AssignPlanSchema } from "./lifecycle-shared";

// ---------------------------------------------------------------------------
// PATCH /platform/stores/:id/subscription-status — set subscription_status (R6.3, R6.4, R6.9)
// ---------------------------------------------------------------------------
router.patch(
  "/platform/stores/:id/subscription-status",
  requireSuperAdmin,
  validate(SubscriptionStatusUpdateSchema),
  async (req, res): Promise<void> => {
    const storeId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const body = req.validatedBody as z.infer<typeof SubscriptionStatusUpdateSchema>;
    const cp = getControlPlaneSupabase();

    // Fetch the store
    const { data: store, error: fetchError } = await cp
      .from("stores")
      .select("id, subscription_status")
      .eq("id", storeId)
      .single();

    if (fetchError || !store) {
      res.status(404).json({ error: "Store not found" });
      return;
    }

    // Validate the update using the pure function
    const result = validateSubscriptionStatusUpdate({
      newStatus: body.subscription_status,
      storeExists: true,
    });

    if (!result.valid) {
      res.status(result.httpStatus).json({ error: result.error });
      return;
    }

    const priorStatus = store.subscription_status;

    // Persist atomically (R6.9)
    const { error: updateError } = await cp
      .from("stores")
      .update({ subscription_status: result.newStatus })
      .eq("id", storeId);

    if (updateError) {
      req.log?.error?.({ err: updateError }, "subscription status update failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    // Audit the change (R6.4)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "update_subscription_status",
      entity: "store",
      entityId: storeId,
      storeId,
      changes: {
        prior_subscription_status: priorStatus,
        new_subscription_status: result.newStatus,
        timestamp: new Date().toISOString(),
      },
    });

    res.json({
      data: { id: storeId, subscription_status: result.newStatus },
    });
  },
);

// ---------------------------------------------------------------------------
// PUT /platform/stores/:id/plan — assign/change plan (R13.8, R13.14, R13.10)
// ---------------------------------------------------------------------------
router.put(
  "/platform/stores/:id/plan",
  requireSuperAdmin,
  validate(AssignPlanSchema),
  async (req, res): Promise<void> => {
    const storeId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const body = req.validatedBody as z.infer<typeof AssignPlanSchema>;
    const cp = getControlPlaneSupabase();

    // Fetch the store
    const { data: store, error: fetchStoreError } = await cp
      .from("stores")
      .select("id, subscription_plan_id")
      .eq("id", storeId)
      .single();

    if (fetchStoreError || !store) {
      res.status(404).json({ error: "Store not found" });
      return;
    }

    // Fetch all plans for the guard check
    const { data: plans, error: fetchPlansError } = await cp
      .from("subscription_plans")
      .select("id, name, name_normalized, price, billing_interval, feature_flags, quota_limits, archived");

    if (fetchPlansError) {
      req.log?.error?.({ err: fetchPlansError }, "failed to fetch plans for assignment");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    const planRecords: PlanRecord[] = (plans ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      name_normalized: p.name_normalized,
      price: Number(p.price),
      billing_interval: p.billing_interval as "monthly" | "yearly",
      feature_flags: (p.feature_flags ?? {}) as Record<string, boolean>,
      quota_limits: (p.quota_limits ?? {}) as Record<string, number>,
      archived: p.archived,
    }));

    // Guard: plan must exist and not be archived (R13.8, R13.14)
    const assignCheck = canAssignPlan(body.plan_id, planRecords);
    if (!assignCheck.success) {
      res.status(assignCheck.httpStatus).json({ error: assignCheck.error });
      return;
    }

    const priorPlanId = store.subscription_plan_id;

    // Persist the plan assignment
    const { error: updateError } = await cp
      .from("stores")
      .update({ subscription_plan_id: body.plan_id })
      .eq("id", storeId);

    if (updateError) {
      req.log?.error?.({ err: updateError }, "plan assignment failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    // Audit the assignment (R13.10)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "assign_plan",
      entity: "store",
      entityId: storeId,
      storeId,
      changes: {
        prior_plan_id: priorPlanId,
        new_plan_id: body.plan_id,
        timestamp: new Date().toISOString(),
      },
    });

    res.json({
      data: { id: storeId, subscription_plan_id: body.plan_id },
    });
  },
);
