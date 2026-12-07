import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { getControlPlaneSupabase } from "../../lib/control-plane-supabase";
import { canArchivePlan, canDeletePlan } from "../../lib/platform/plans";
import { writePlatformAudit } from "../../lib/platform/audit";
import { router } from "./plans-shared";

// ---------------------------------------------------------------------------
// POST /platform/plans/:id/archive — archive plan (R13.6, R13.13, R13.10)
// ---------------------------------------------------------------------------
router.post(
  "/platform/plans/:id/archive",
  requireSuperAdmin,
  async (req, res): Promise<void> => {
    const planId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const cp = getControlPlaneSupabase();

    // Verify the plan exists
    const { data: plan, error: fetchError } = await cp
      .from("subscription_plans")
      .select("id, name, archived")
      .eq("id", planId)
      .single();

    if (fetchError || !plan) {
      res.status(404).json({ error: "Plan not found" });
      return;
    }

    if (plan.archived) {
      res.json({ data: plan, message: "Plan is already archived" });
      return;
    }

    // Guard: count assigned stores (R13.13)
    const { count, error: countError } = await cp
      .from("stores")
      .select("id", { count: "exact", head: true })
      .eq("subscription_plan_id", planId);

    if (countError) {
      req.log?.error?.({ err: countError }, "failed to count stores for archive guard");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    const archiveCheck = canArchivePlan(planId, count ?? 0);
    if (!archiveCheck.success) {
      res.status(archiveCheck.httpStatus).json({ error: archiveCheck.error });
      return;
    }

    // Archive the plan
    const { data: updated, error: updateError } = await cp
      .from("subscription_plans")
      .update({ archived: true })
      .eq("id", planId)
      .select("*")
      .single();

    if (updateError || !updated) {
      req.log?.error?.({ err: updateError }, "plan archive failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    // Audit (R13.10)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "archive_plan",
      entity: "plan",
      entityId: planId,
      changes: {
        prior_archived: false,
        new_archived: true,
        timestamp: new Date().toISOString(),
      },
    });

    res.json({ data: updated });
  },
);

// ---------------------------------------------------------------------------
// DELETE /platform/plans/:id — delete plan (R13.9, R13.10)
// ---------------------------------------------------------------------------
router.delete(
  "/platform/plans/:id",
  requireSuperAdmin,
  async (req, res): Promise<void> => {
    const planId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const cp = getControlPlaneSupabase();

    // Verify the plan exists
    const { data: plan, error: fetchError } = await cp
      .from("subscription_plans")
      .select("id, name")
      .eq("id", planId)
      .single();

    if (fetchError || !plan) {
      res.status(404).json({ error: "Plan not found" });
      return;
    }

    // Guard: count assigned stores (R13.9)
    const { count, error: countError } = await cp
      .from("stores")
      .select("id", { count: "exact", head: true })
      .eq("subscription_plan_id", planId);

    if (countError) {
      req.log?.error?.({ err: countError }, "failed to count stores for delete guard");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    const deleteCheck = canDeletePlan(planId, count ?? 0);
    if (!deleteCheck.success) {
      res.status(deleteCheck.httpStatus).json({ error: deleteCheck.error });
      return;
    }

    // Delete the plan
    const { error: deleteError } = await cp
      .from("subscription_plans")
      .delete()
      .eq("id", planId);

    if (deleteError) {
      req.log?.error?.({ err: deleteError }, "plan deletion failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    // Audit (R13.10)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "delete_plan",
      entity: "plan",
      entityId: planId,
      changes: {
        name: plan.name,
        timestamp: new Date().toISOString(),
      },
    });

    res.status(204).end();
  },
);
