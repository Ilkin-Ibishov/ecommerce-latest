import { Router } from "express";
import type { z } from "zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { validate } from "../../middlewares/validate";
import { CreateBannerSchema, UpdateBannerSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { auditLabel } from "../../lib/audit-label";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { isSafeBannerUrl } from "@workspace/common";

const router = Router();

function normalizeOptionalUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

router.get("/admin/banners", requireTeam, guard("GET /admin/banners"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { data, error } = await (ctx.admin as any).from("banners").select("*").order("sort_order").order("id", { ascending: true });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json(data ?? []);
});

router.post("/admin/banners", requireTeam, guard("POST /admin/banners"), validate(CreateBannerSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const body = req.validatedBody as z.infer<typeof CreateBannerSchema>;
  const { title, subtitle, image_url, cta_text, cta_url, sort_order, active } = body;
  if (!isSafeBannerUrl(cta_url)) {
    res.status(400).json({ error: "Invalid cta_url: must be a relative path (/...) or http(s):// URL" });
    return;
  }
  if (!isSafeBannerUrl(image_url)) {
    res.status(400).json({ error: "Invalid image_url: must be a relative path (/...) or http(s):// URL" });
    return;
  }
  const { data, error } = await (ctx.admin as any).from("banners").insert({
    title, subtitle: subtitle ?? null, image_url: normalizeOptionalUrl(image_url),
    cta_text: cta_text ?? null, cta_url: normalizeOptionalUrl(cta_url),
    sort_order: sort_order ?? 0, active: active ?? true,
  }).select("id").single();
  if (error || !data) {
    sendDbError(req, res, error ?? new Error("Insert banner failed"));
    return;
  }
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "create_banner", entityType: "banner", entityId: data.id, details: body });
  res.status(201).json({ id: data.id });
});

router.patch("/admin/banners/:id", requireTeam, guard("PATCH /admin/banners/:id"), validate(UpdateBannerSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = param(req, "id");
  const body = req.validatedBody as z.infer<typeof UpdateBannerSchema>;
  const { title, subtitle, image_url, cta_text, cta_url, sort_order, active } = body;
  if (!isSafeBannerUrl(cta_url)) {
    res.status(400).json({ error: "Invalid cta_url: must be a relative path (/...) or http(s):// URL" });
    return;
  }
  if (!isSafeBannerUrl(image_url)) {
    res.status(400).json({ error: "Invalid image_url: must be a relative path (/...) or http(s):// URL" });
    return;
  }
  const { data, error } = await (ctx.admin as any).from("banners").update({
    title, subtitle: subtitle ?? null, image_url: normalizeOptionalUrl(image_url),
    cta_text: cta_text ?? null, cta_url: normalizeOptionalUrl(cta_url),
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
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "update_banner", entityType: "banner", entityId: id, details: body });
  res.json({ success: true });
});

router.delete("/admin/banners/:id", requireTeam, guard("DELETE /admin/banners/:id"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = param(req, "id");
  // #652: keep the name; the row is gone once the delete succeeds.
  const label = await auditLabel(ctx.admin, "banner", id);
  const { data, error } = await (ctx.admin as any).from("banners").delete().eq("id", id).select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!data?.length) {
    res.status(404).json({ error: "Banner not found" });
    return;
  }
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "delete_banner", entityType: "banner", entityId: id, details: { label } });
  res.json({ success: true });
});

export default router;
