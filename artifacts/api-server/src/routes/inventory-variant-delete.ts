import type { Request, Response } from "express";
import { writeAudit } from "../lib/audit";
import { router, requireTeam, guard } from "./inventory-shared";
import { param } from "../lib/param";
import { callAdminRpc, isStErrorCode, sendDbError } from "../lib/db-error";

// #785 US-5: admin_delete_variant refuses the default variant (ST219) and one with history (ST224).
router.delete("/admin/variants/:id", requireTeam, guard("DELETE /admin/variants/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const variantId = param(req, "id");

  const { data: existing, error: readErr } = await admin
    .from("product_variants")
    .select("id, sku")
    .eq("id", variantId)
    .maybeSingle();
  if (readErr) { sendDbError(req, res, readErr); return; }
  if (!existing) { res.status(404).json({ error: "Variant not found" }); return; }

  const { error } = await callAdminRpc(admin, "admin_delete_variant", { p_variant_id: variantId, p_actor_id: user.id });
  if (error) {
    if (isStErrorCode(error, "ST002")) { res.status(404).json({ error: "Variant not found" }); return; }
    if (isStErrorCode(error, "ST219")) { res.status(409).json({ error: "variant_is_default", code: "variant_is_default" }); return; }
    if (isStErrorCode(error, "ST224")) { res.status(409).json({ error: "variant_has_history", code: "variant_has_history" }); return; }
    sendDbError(req, res, error, { logMessage: "Failed to delete variant" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "delete_variant",
    entityType: "product_variant",
    entityId: variantId,
    details: { label: existing.sku ?? variantId },
  });
  res.json({ success: true });
});
