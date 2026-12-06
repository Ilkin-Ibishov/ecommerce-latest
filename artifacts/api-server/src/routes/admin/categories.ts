import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { sendDbError } from "../../lib/db-error";

const router = Router();

const CategoryTranslationSchema = z.object({
  lang_code: z.enum(["az", "ru", "en"]),
  title: z.string().min(1),
});

const CategoryWriteSchema = z.object({
  slug: z.string().min(1),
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

router.post("/admin/categories", requireAdmin, validate(CategoryWriteSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const { slug, icon_url, parent_id, translations } = req.validatedBody as z.infer<typeof CategoryWriteSchema>;

  const { data: cat, error } = await admin
    .from("categories")
    .insert({ slug, icon_url: icon_url ?? null, parent_id: parent_id ?? null })
    .select("id")
    .single();
  if (error || !cat) {
    sendDbError(req, res, error ?? new Error("Failed to create category"));
    return;
  }

  if (translations?.length) {
    const { error: transErr } = await admin
      .from("category_translations")
      .insert(translations.map((t) => ({ lang_code: t.lang_code, title: t.title, category_id: cat.id })));
    if (transErr) {
      await admin.from("categories").delete().eq("id", cat.id);
      sendDbError(req, res, transErr);
      return;
    }
  }
  res.status(201).json({ id: cat.id });
});

router.patch("/admin/categories/:id", requireAdmin, validate(CategoryWriteSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { slug, icon_url, parent_id, translations } = req.validatedBody as z.infer<typeof CategoryWriteSchema>;

  const { data: updated, error: updateErr } = await admin
    .from("categories")
    .update({ slug, icon_url: icon_url ?? null, parent_id: parent_id ?? null })
    .eq("id", rawId)
    .select("id");

  if (updateErr) {
    sendDbError(req, res, updateErr);
    return;
  }
  if (!updated || updated.length === 0) {
    res.status(404).json({ error: "Category not found" });
    return;
  }

  const { error: delErr } = await admin.from("category_translations").delete().eq("category_id", rawId);
  if (delErr) {
    sendDbError(req, res, delErr);
    return;
  }

  if (translations?.length) {
    const { error: insErr } = await admin
      .from("category_translations")
      .insert(translations.map((t) => ({ lang_code: t.lang_code, title: t.title, category_id: rawId })));
    if (insErr) {
      sendDbError(req, res, insErr);
      return;
    }
  }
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
  res.json({ success: true });
});

export default router;
