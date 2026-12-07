import type { z } from "zod";
import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { validate } from "../../middlewares/validate";
import { getControlPlaneSupabase } from "../../lib/control-plane-supabase";
import { validatePlanCreate, type PlanRecord } from "../../lib/platform/plans";
import { writePlatformAudit } from "../../lib/platform/audit";
import { router, CreatePlanSchema } from "./plans-shared";

// ---------------------------------------------------------------------------
// GET /platform/plans — list all plans (R13.6: archived excluded from assignable)
// ---------------------------------------------------------------------------
router.get(
  "/platform/plans",
  requireSuperAdmin,
  async (req, res): Promise<void> => {
    const cp = getControlPlaneSupabase();

    const { data: plans, error } = await cp
      .from("subscription_plans")
      .select("*")
      .order("created_at", { ascending: true });

    if (error) {
      req.log?.error?.({ err: error }, "failed to list plans");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    // Return all plans for management, but mark assignable status
    const result = (plans ?? []).map((plan) => ({
      ...plan,
      assignable: !plan.archived,
    }));

    res.json({ data: result });
  },
);

// ---------------------------------------------------------------------------
// POST /platform/plans — create a plan (R13.1, R13.2, R13.3, R13.4, R13.10)
// ---------------------------------------------------------------------------
router.post(
  "/platform/plans",
  requireSuperAdmin,
  validate(CreatePlanSchema),
  async (req, res): Promise<void> => {
    const body = req.validatedBody as z.infer<typeof CreatePlanSchema>;
    const cp = getControlPlaneSupabase();

    // Fetch existing plans for collision check
    const { data: existingPlans, error: fetchError } = await cp
      .from("subscription_plans")
      .select("id, name, name_normalized, price, billing_interval, feature_flags, quota_limits, archived");

    if (fetchError) {
      req.log?.error?.({ err: fetchError }, "failed to fetch plans for collision check");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    // Map to PlanRecord for the pure validation
    const planRecords: PlanRecord[] = (existingPlans ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      name_normalized: p.name_normalized,
      price: Number(p.price),
      billing_interval: p.billing_interval as "monthly" | "yearly",
      feature_flags: (p.feature_flags ?? {}) as Record<string, boolean>,
      quota_limits: (p.quota_limits ?? {}) as Record<string, number>,
      archived: p.archived,
    }));

    const validation = validatePlanCreate(
      {
        name: body.name,
        price: body.price,
        billing_interval: body.billing_interval,
        feature_flags: body.feature_flags,
        quota_limits: body.quota_limits,
      },
      planRecords,
    );

    if (!validation.valid) {
      res.status(validation.httpStatus).json({ error: validation.errors.join("; ") });
      return;
    }

    // Insert the plan
    const nameNormalized = body.name.trim().toLowerCase();
    const { data: inserted, error: insertError } = await cp
      .from("subscription_plans")
      .insert({
        name: body.name.trim(),
        name_normalized: nameNormalized,
        price: body.price,
        billing_interval: body.billing_interval,
        feature_flags: body.feature_flags,
        quota_limits: body.quota_limits,
      })
      .select("*")
      .single();

    if (insertError || !inserted) {
      req.log?.error?.({ err: insertError }, "plan creation failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    // Audit the creation (R13.10)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "create_plan",
      entity: "plan",
      entityId: inserted.id,
      changes: {
        name: inserted.name,
        price: Number(inserted.price),
        billing_interval: inserted.billing_interval,
        timestamp: new Date().toISOString(),
      },
    });

    res.status(201).json({ data: inserted });
  },
);
