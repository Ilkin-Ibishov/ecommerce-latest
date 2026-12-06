import { Router } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";

const router = Router();

router.get("/admin/settings", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { data, error } = await (ctx.admin as any)
    .from("store_settings").select("key, value, description").order("key");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const settings: Record<string, string> = {};
  (data ?? []).forEach((row: any) => { settings[row.key] = row.value; });
  res.json(settings);
});

router.patch("/admin/settings", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const updates = req.body as Record<string, string>;
  if (!updates || typeof updates !== "object" || Array.isArray(updates)) {
    res.status(400).json({ error: "Body must be a key-value object" });
    return;
  }
  // Per-key validation
  if ("brand_banner_enabled" in updates && updates.brand_banner_enabled !== "true" && updates.brand_banner_enabled !== "false") {
    res.status(400).json({ error: 'Value must be "true" or "false"' });
    return;
  }

  const rows = Object.entries(updates).map(([key, value]) => ({
    key, value: String(value), updated_at: new Date().toISOString(),
  }));
  const { error } = await (ctx.admin as any).from("store_settings").upsert(rows, { onConflict: "store_id,key" });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  writeAudit({
    admin: ctx.admin, req,
    actorId: ctx.user.id, action: "update_settings",
    entityType: "store_settings", entityId: null, details: updates,
  });
  res.json({ success: true });
});

export default router;
