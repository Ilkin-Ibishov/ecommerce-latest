import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { getControlPlaneSupabase } from "../../lib/control-plane-supabase";
import { transitionPlatformStatus, type PlatformStatus } from "../../lib/platform/lifecycle";
import { writePlatformAudit } from "../../lib/platform/audit";
import { syncSharedStoreStatus } from "../../lib/platform/shared-status";
import { router } from "./lifecycle-shared";

// ---------------------------------------------------------------------------
// POST /platform/stores/:id/suspend — →suspended ≤5s; idempotent (R3.1, R3.8)
// ---------------------------------------------------------------------------
router.post(
  "/platform/stores/:id/suspend",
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
    const result = transitionPlatformStatus(priorStatus, "suspend");

    if (!result.success) {
      if (result.reason === "already_in_state") {
        // Idempotent success (R3.8)
        res.status(200).json({
          data: { id: storeId, platform_status: "suspended" },
          message: "Store is already suspended",
        });
        return;
      }
      // Illegal transition → 409
      res.status(409).json({
        error: `Cannot suspend a store with status '${priorStatus}'`,
      });
      return;
    }

    // Apply the transition: set suspended status + metadata
    const now = new Date().toISOString();
    const { error: updateError } = await cp
      .from("stores")
      .update({
        platform_status: result.newStatus,
        suspended_at: now,
        status_before_suspend: priorStatus,
      })
      .eq("id", storeId);

    if (updateError) {
      req.log?.error?.({ err: updateError }, "store suspend update failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    await syncSharedStoreStatus(storeId, result.newStatus);

    // Audit the status change (R3.6)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "suspend_store",
      entity: "store",
      entityId: storeId,
      storeId,
      changes: {
        prior_status: priorStatus,
        new_status: result.newStatus,
        timestamp: now,
      },
    });

    res.status(200).json({
      data: { id: storeId, platform_status: result.newStatus },
    });
  },
);

// ---------------------------------------------------------------------------
// POST /platform/stores/:id/reactivate — suspended→active ≤5s; idempotent (R3.2, R3.9)
// ---------------------------------------------------------------------------
router.post(
  "/platform/stores/:id/reactivate",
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
    const result = transitionPlatformStatus(priorStatus, "reactivate");

    if (!result.success) {
      if (result.reason === "already_in_state") {
        // Idempotent success (R3.9)
        res.status(200).json({
          data: { id: storeId, platform_status: "active" },
          message: "Store is already active",
        });
        return;
      }
      // Illegal transition → 409
      res.status(409).json({
        error: `Cannot reactivate a store with status '${priorStatus}'`,
      });
      return;
    }

    // Apply the transition: clear suspension metadata
    const now = new Date().toISOString();
    const { error: updateError } = await cp
      .from("stores")
      .update({
        platform_status: result.newStatus,
        suspended_at: null,
        status_before_suspend: null,
      })
      .eq("id", storeId);

    if (updateError) {
      req.log?.error?.({ err: updateError }, "store reactivate update failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    await syncSharedStoreStatus(storeId, result.newStatus);

    // Audit the status change (R3.6)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "reactivate_store",
      entity: "store",
      entityId: storeId,
      storeId,
      changes: {
        prior_status: priorStatus,
        new_status: result.newStatus,
        timestamp: now,
      },
    });

    res.status(200).json({
      data: { id: storeId, platform_status: result.newStatus },
    });
  },
);

// ---------------------------------------------------------------------------
// POST /platform/stores/:id/disable — active|suspended → disabled (R5.4)
// ---------------------------------------------------------------------------
router.post(
  "/platform/stores/:id/disable",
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
    const result = transitionPlatformStatus(priorStatus, "disable");

    if (!result.success) {
      // Illegal transition or already disabled → 409 (R5.3)
      res.status(409).json({
        error: result.reason === "already_in_state"
          ? `Store is already ${priorStatus}`
          : `Cannot disable a store with status '${priorStatus}'`,
      });
      return;
    }

    // Apply the transition
    const { error: updateError } = await cp
      .from("stores")
      .update({ platform_status: result.newStatus })
      .eq("id", storeId);

    if (updateError) {
      req.log?.error?.({ err: updateError }, "store disable update failed");
      res.status(500).json({ error: "Internal server error" });
      return;
    }

    await syncSharedStoreStatus(storeId, result.newStatus);

    // Audit the status change (R5.8)
    writePlatformAudit({
      actorId: req.superAdmin!.userId,
      action: "disable_store",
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
