import { Router } from "express";
import type { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { UpdateStoreSettingsSchema } from "./schemas";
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

router.patch("/admin/settings", requireAdmin, validate(UpdateStoreSettingsSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const updates = req.validatedBody as z.infer<typeof UpdateStoreSettingsSchema>;

  const rows = Object.entries(updates)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .map(([key, value]) => ({
      key, value, updated_at: new Date().toISOString(),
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
