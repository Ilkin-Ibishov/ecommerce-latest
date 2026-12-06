import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";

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

function dbErrorStatus(error: { code?: string } | null | undefined): number {
  if (!error?.code) return 500;
  if (error.code === "23505" || error.code === "23503") return 409;
  if (error.code === "22P02" || error.code === "23502" || error.code === "23514") return 400;
  return 500;
}

router.post("/admin/categories", requireAdmin, validate(CategoryWriteSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const { slug, icon_url, parent_id, translations } = req.validatedBody as z.infer<typeof CategoryWriteSchema>;

  const { data: cat, error } = await admin
    .from("categories")
    .insert({ slug, icon_url: icon_url ?? null, parent_id: parent_id ?? null })
    .select("id")
    .single();
  if (error || !cat) {
    res.status(error ? dbErrorStatus(error) : 500).json({ error: error?.message ?? "Failed to create category" });
    return;
  }

  if (translations?.length) {
    const { error: transErr } = await admin
      .from("category_translations")
      .insert(translations.map((t) => ({ lang_code: t.lang_code, title: t.title, category_id: cat.id })));
    if (transErr) {
      await admin.from("categories").delete().eq("id", cat.id);
      res.status(dbErrorStatus(transErr)).json({ error: transErr.message });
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
    res.status(dbErrorStatus(updateErr)).json({ error: updateErr.message });
    return;
  }
  if (!updated || updated.length === 0) {
    res.status(404).json({ error: "Category not found" });
    return;
  }

  const { error: delErr } = await admin.from("category_translations").delete().eq("category_id", rawId);
  if (delErr) {
    res.status(dbErrorStatus(delErr)).json({ error: delErr.message });
    return;
  }

  if (translations?.length) {
    const { error: insErr } = await admin
      .from("category_translations")
      .insert(translations.map((t) => ({ lang_code: t.lang_code, title: t.title, category_id: rawId })));
    if (insErr) {
      res.status(dbErrorStatus(insErr)).json({ error: insErr.message });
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
    res.status(dbErrorStatus(error)).json({ error: error.message });
    return;
  }
  if (!data || data.length === 0) {
    res.status(404).json({ error: "Category not found" });
    return;
  }
  res.json({ success: true });
});

export default router;
