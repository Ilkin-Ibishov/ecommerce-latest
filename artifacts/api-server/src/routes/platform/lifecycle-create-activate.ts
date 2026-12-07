import type { z } from "zod";
import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { validate } from "../../middlewares/validate";
import { getControlPlaneSupabase } from "../../lib/control-plane-supabase";
import {
  transitionPlatformStatus,
  createStoreDefaults,
  checkNameCollision,
  type PlatformStatus,
} from "../../lib/platform/lifecycle";
import { writePlatformAudit } from "../../lib/platform/audit";
import { syncSharedStoreStatus } from "../../lib/platform/shared-status";
import { router, CreateStoreSchema } from "./lifecycle-shared";


// ---------------------------------------------------------------------------
// POST /platform/stores — Create a Store_Registry entry (R5.1, R5.9, R5.10, R6.2)
// ---------------------------------------------------------------------------
router.post(
  "/platform/stores",
  requireSuperAdmin,
  validate(CreateStoreSchema),
  async (req, res): Promise<void> => {
    const body = req.validatedBody as z.infer<typeof CreateStoreSchema>;
    const cp = getControlPlaneSupabase();

    // Case-insensitive name collision check (R5.6)
    const { data: existingStores, error: fetchError } = await cp
      .from("stores")
      .select("name_normalized");

    if (fetchError) {
      req.log?.error?.({ err: fetchError }, "failed to fetch stores for collision check");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    const existingNames = (existingStores ?? []).map((s) => s.name_normalized);
    if (checkNameCollision(body.name, existingNames)) {
      res.status(409).json({ error: "A store with this name already exists" });
      return;
    }

    // Defaults for new store (R5.1, R6.2)
    const defaults = createStoreDefaults();

    const { data: inserted, error: insertError } = await cp
      .from("stores")
      .insert({
        name: body.name,
        name_normalized: body.name.toLowerCase(),
        instance_url: body.instance_url,
        metrics_endpoint_url: body.metrics_endpoint_url,
        per_store_credential_hash: body.per_store_credential_hash,
        owner_email: body.owner_email,
        platform_status: defaults.platformStatus,
        subscription_status: defaults.subscriptionStatus,
      })
      .select("id, name, platform_status, subscription_status, created_at")
      .single();

    if (insertError || !inserted) {
      req.log?.error?.({ err: insertError }, "store creation failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    // Audit the creation (R5.8)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "create_store",
      entity: "store",
      entityId: inserted.id,
      storeId: inserted.id,
      changes: {
        prior_status: null,
        new_platform_status: defaults.platformStatus,
        new_subscription_status: defaults.subscriptionStatus,
        timestamp: new Date().toISOString(),
      },
    });

    res.status(201).json({ data: inserted });
  },
);

// ---------------------------------------------------------------------------
// POST /platform/stores/:id/activate — onboarding → active (R5.2)
// ---------------------------------------------------------------------------
router.post(
  "/platform/stores/:id/activate",
  requireSuperAdmin,
  async (req, res): Promise<void> => {
    const storeId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const cp = getControlPlaneSupabase();

    // Fetch the store (R3.10 → 404 on unknown)
    const { data: store, error: fetchError } = await cp
      .from("stores")
      .select("id, platform_status")
      .eq("id", storeId)
      .single();

    if (fetchError || !store) {
      res.status(404).json({ error: "Store not found" });
      return;
    }

    const priorStatus: PlatformStatus = store.platform_status;
    const result = transitionPlatformStatus(priorStatus, "activate");

    if (!result.success) {
      // Illegal transition → 409 (R5.3)
      res.status(409).json({
        error: result.reason === "already_in_state"
          ? `Store is already ${priorStatus}`
          : `Cannot activate a store with status '${priorStatus}'`,
      });
      return;
    }

    // Apply the transition
    const { error: updateError } = await cp
      .from("stores")
      .update({ platform_status: result.newStatus })
      .eq("id", storeId);

    if (updateError) {
      req.log?.error?.({ err: updateError }, "store activation update failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    await syncSharedStoreStatus(storeId, result.newStatus);

    // Audit the status change (R5.8)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "activate_store",
      entity: "store",
      entityId: storeId,
      storeId,
      changes: {
        prior_status: priorStatus,
        new_status: result.newStatus,
        timestamp: new Date().toISOString(),
      },
    });

    res.json({
      data: { id: storeId, platform_status: result.newStatus },
    });
  },
);
