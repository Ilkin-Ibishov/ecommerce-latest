import { Router } from "express";
import type { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { CreateBannerSchema, UpdateBannerSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";

const router = Router();

/**
 * Validates banner URLs (`cta_url` / `image_url`): allows empty/null, safe
 * single-slash relative paths (`/products`), or `http(s)://` URLs. Rejects
 * protocol-relative (`//...`) and dangerous schemes (`javascript:`, `data:`, `vbscript:`).
 */
export function isSafeBannerUrl(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/[\r\n\0]/.test(trimmed)) return false;

  const compact = trimmed.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (compact.startsWith("//") || compact.startsWith("/\\")) return false;

  if (trimmed.startsWith("/")) {
    return true;
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function normalizeOptionalUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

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

router.patch("/admin/banners/:id", requireAdmin, validate(UpdateBannerSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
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
