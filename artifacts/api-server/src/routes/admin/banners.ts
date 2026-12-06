import { Router } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { CreateBannerSchema, UpdateBannerSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";

const router = Router();

router.get("/admin/banners", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { data, error } = await (ctx.admin as any).from("banners").select("*").order("sort_order");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json(data ?? []);
});

router.post("/admin/banners", requireAdmin, validate(CreateBannerSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { title, subtitle, image_url, cta_text, cta_url, sort_order, active } = req.body;
  const { data, error } = await (ctx.admin as any).from("banners").insert({
    title, subtitle: subtitle ?? null, image_url: image_url ?? null,
    cta_text: cta_text ?? null, cta_url: cta_url ?? null,
    sort_order: sort_order ?? 0, active: active ?? true,
  }).select("id").single();
  if (error || !data) {
    sendDbError(req, res, error ?? new Error("Insert banner failed"));
    return;
  }
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "create_banner", entityType: "banner", entityId: data.id, details: req.body });
  res.status(201).json({ id: data.id });
});

router.patch("/admin/banners/:id", requireAdmin, validate(UpdateBannerSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { title, subtitle, image_url, cta_text, cta_url, sort_order, active } = req.body;
  const { data, error } = await (ctx.admin as any).from("banners").update({
    title, subtitle: subtitle ?? null, image_url: image_url ?? null,
    cta_text: cta_text ?? null, cta_url: cta_url ?? null,
    sort_order: sort_order ?? 0, active: !!active,
  }).eq("id", id).select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!data?.length) {
    res.status(404).json({ error: "Banner not found" });
    return;
  }
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "update_banner", entityType: "banner", entityId: id, details: req.body });
  res.json({ success: true });
});

router.delete("/admin/banners/:id", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { data, error } = await (ctx.admin as any).from("banners").delete().eq("id", id).select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!data?.length) {
    res.status(404).json({ error: "Banner not found" });
    return;
  }
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "delete_banner", entityType: "banner", entityId: id, details: {} });
  res.json({ success: true });
});

export default router;
