import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, isStErrorCode, sendDbError } from "../../lib/db-error";

const router = Router();

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const CategoryTranslationSchema = z.object({
  lang_code: z.enum(["az", "ru", "en"]),
  title: z.string().trim().min(1),
});

const CategoryWriteSchema = z.object({
  slug: z.string().trim().regex(SLUG_REGEX, "Slug must contain only lowercase letters, numbers, and hyphens"),
  icon_url: z.string().nullable().optional(),
  parent_id: z.string().uuid().nullable().optional(),
  translations: z
    .array(CategoryTranslationSchema)
    .refine(
      (arr) => new Set(arr.map((t) => t.lang_code)).size === arr.length,
      "Duplicate lang_code in translations",
    )
    .optional(),
});

async function validateParentCategory(
  admin: NonNullable<Express.Request["admin"]>,
  parentId: string,
  selfId?: string,
): Promise<string | null> {
  if (selfId && parentId === selfId) {
    return "Category cannot be its own parent";
  }
  const { data: parent, error } = await admin
    .from("categories")
    .select("id, parent_id")
    .eq("id", parentId)
    .maybeSingle();
  if (error) {
    return error.message;
  }
  if (!parent) {
    return "Parent category not found";
  }
  if (parent.parent_id !== null) {
    return "Parent category must be a root category";
  }
  if (selfId) {
    const { data: children, error: childErr } = await admin
      .from("categories")
      .select("id")
      .eq("parent_id", selfId)
      .limit(1);
    if (childErr) {
      return childErr.message;
    }
    if (children && children.length > 0) {
      return "Cannot move a category that has subcategories under another parent";
    }
  }
  return null;
}

router.post("/admin/categories", requireAdmin, validate(CategoryWriteSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const { slug, icon_url, parent_id, translations } = req.validatedBody as z.infer<typeof CategoryWriteSchema>;

  if (parent_id) {
    const parentErr = await validateParentCategory(admin, parent_id);
    if (parentErr) {
      res.status(400).json({ error: parentErr });
      return;
    }
  }

  const { data: catId, error } = await callAdminRpc(admin, "admin_save_category", {
    p_category_id: null,
    p_slug: slug,
    p_icon_url: icon_url ?? null,
    p_parent_id: parent_id ?? null,
    p_translations: translations ?? [],
  });
  if (error || typeof catId !== "string") {
    sendDbError(req, res, error ?? new Error("Failed to create category"));
    return;
  }
  writeAudit({
    admin,
    req,
    actorId: req.user!.id,
    action: "create_category",
    entityType: "category",
    entityId: catId,
    details: { slug, parent_id: parent_id ?? null },
  });
  res.status(201).json({ id: catId });
});

router.patch("/admin/categories/:id", requireAdmin, validate(CategoryWriteSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { slug, icon_url, parent_id, translations } = req.validatedBody as z.infer<typeof CategoryWriteSchema>;

  if (parent_id) {
    const parentErr = await validateParentCategory(admin, parent_id, rawId);
    if (parentErr) {
      res.status(400).json({ error: parentErr });
      return;
    }
  }

  const { error: saveErr } = await callAdminRpc(admin, "admin_save_category", {
    p_category_id: rawId,
    p_slug: slug,
    p_icon_url: icon_url ?? null,
    p_parent_id: parent_id ?? null,
    p_translations: translations ?? [],
  });

  if (saveErr) {
    if (isStErrorCode(saveErr, "ST016")) {
      res.status(404).json({ error: "Category not found" });
      return;
    }
    sendDbError(req, res, saveErr);
    return;
  }
  writeAudit({
    admin,
    req,
    actorId: req.user!.id,
    action: "update_category",
    entityType: "category",
    entityId: rawId,
    details: { slug, parent_id: parent_id ?? null },
  });
  res.json({ success: true });
});

router.delete("/admin/categories/:id", requireAdmin, async (req, res): Promise<void> => {
  const admin = req.admin!;
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { data, error } = await admin.from("categories").delete().eq("id", rawId).select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!data || data.length === 0) {
    res.status(404).json({ error: "Category not found" });
    return;
  }
  writeAudit({
    admin,
    req,
    actorId: req.user!.id,
    action: "delete_category",
    entityType: "category",
    entityId: rawId,
    details: {},
  });
  res.json({ success: true });
});

export default router;
