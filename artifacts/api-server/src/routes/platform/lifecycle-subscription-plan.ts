import type { z } from "zod";
import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { validate } from "../../middlewares/validate";
import { getControlPlaneSupabase } from "../../lib/control-plane-supabase";
import { validateSubscriptionStatusUpdate } from "../../lib/platform/subscription";
import { writePlatformAudit } from "../../lib/platform/audit";
import { router, SubscriptionStatusUpdateSchema } from "./lifecycle-shared";
import { param } from "../../lib/param";
import { sendInternalError } from "../../lib/db-error";

// ---------------------------------------------------------------------------
// PATCH /platform/stores/:id/subscription-status — set subscription_status (R6.3, R6.4, R6.9)
// ---------------------------------------------------------------------------
router.patch(
  "/platform/stores/:id/subscription-status",
  requireSuperAdmin,
  validate(SubscriptionStatusUpdateSchema),
  async (req, res): Promise<void> => {
    const storeId = param(req, "id");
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
      sendInternalError(req, res, { err: updateError }, "subscription status update failed");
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

// PUT /platform/stores/:id/plan was removed (issue #378): it wrote control_plane.stores.subscription_plan_id, a
// column that never existed. A store's plan is store_plan_invoices in the shared database (decisions.md
// 2026-12-13), chosen by the owner and confirmed on the Plan payments page (routes/platform/plan-invoices.ts).
