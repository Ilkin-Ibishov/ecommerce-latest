import type { Request, Response } from "express";
import { writeAudit } from "../lib/audit";
import { router, requireTeam, guard } from "./inventory-shared";
import { param } from "../lib/param";
import { callAdminRpc, isStErrorCode, sendDbError } from "../lib/db-error";

// Phase 4 (#754): atomic default-variant switch, archive, and restore.
// Database triggers enforce ST219 (default variant), ST220 (active reservations), and ST221 (archived default).

router.post("/admin/variants/:id/set-default", requireTeam, guard("POST /admin/variants/:id/set-default"), async (req: Request, res: Response): Promise<void> => {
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

  const { error } = await callAdminRpc(admin, "set_default_variant", { p_variant_id: variantId });
  if (error) {
    if (isStErrorCode(error, "ST002")) {
      res.status(404).json({ error: "Variant not found" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to switch default variant" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "set_default_variant",
    entityType: "product_variant",
    entityId: variantId,
    details: { label: existing.sku ?? variantId },
  });
  res.json({ success: true });
});

router.post("/admin/variants/:id/archive", requireTeam, guard("POST /admin/variants/:id/archive"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const variantId = param(req, "id");

  const { data: existing, error: readErr } = await admin
    .from("product_variants")
    .select("id, sku, archived_at")
    .eq("id", variantId)
    .maybeSingle();
  if (readErr) { sendDbError(req, res, readErr); return; }
  if (!existing) { res.status(404).json({ error: "Variant not found" }); return; }
  if (existing.archived_at) { res.json({ success: true }); return; }

  const { data: updated, error } = await admin
    .from("product_variants")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", variantId)
    .is("archived_at", null)
    .select("id")
    .maybeSingle();
  if (error) { sendDbError(req, res, error, { logMessage: "Failed to archive variant" }); return; }
  if (!updated) { res.json({ success: true }); return; }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "archive_variant",
    entityType: "product_variant",
    entityId: variantId,
    details: { label: existing.sku ?? variantId },
  });
  res.json({ success: true });
});

router.post("/admin/variants/:id/restore", requireTeam, guard("POST /admin/variants/:id/restore"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const variantId = param(req, "id");

  const { data: existing, error: readErr } = await admin
    .from("product_variants")
    .select("id, sku, archived_at")
    .eq("id", variantId)
    .maybeSingle();
  if (readErr) { sendDbError(req, res, readErr); return; }
  if (!existing) { res.status(404).json({ error: "Variant not found" }); return; }
  if (!existing.archived_at) { res.json({ success: true }); return; }

  const { data: updated, error } = await admin
    .from("product_variants")
    .update({ archived_at: null })
    .eq("id", variantId)
    .not("archived_at", "is", null)
    .select("id")
    .maybeSingle();
  if (error) { sendDbError(req, res, error, { logMessage: "Failed to restore variant" }); return; }
  if (!updated) { res.json({ success: true }); return; }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "restore_variant",
    entityType: "product_variant",
    entityId: variantId,
    details: { label: existing.sku ?? variantId },
  });
  res.json({ success: true });
});
