import sanitizeHtml from "sanitize-html";
import type { Database } from "@workspace/supabase-types";
import { requireAdmin } from "../middlewares/requireAdmin";
import { writeAudit } from "../lib/audit";
import { router, SUPPORTED_LOCALES, SANITIZE_CONFIG, type Locale } from "./pages-shared";

/**
 * PUT /api/admin/pages/:id/translations/:locale
 * Admin-only — upsert a page translation for the given locale.
 * Validates title, content size, meta_title, meta_description.
 */
router.put("/admin/pages/:id/translations/:locale", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const rawLocale = Array.isArray(req.params.locale) ? req.params.locale[0] : req.params.locale;
  const id = rawId;
  const locale = rawLocale;

  // Validate locale
  if (!SUPPORTED_LOCALES.includes(locale as Locale)) {
    res.status(400).json({ error: `Invalid locale. Supported: ${SUPPORTED_LOCALES.join(", ")}` });
    return;
  }

  // Verify page exists
  const { data: page, error: pageError } = await ctx.admin
    .from("pages")
    .select("id")
    .eq("id", id)
    .single();

  if (pageError || !page) {
    res.status(404).json({ error: "Page not found" });
    return;
  }

  const { title, content, meta_title, meta_description } = req.body;

  // Validate title (required, max 200 chars)
  if (typeof title !== "string" || title.length === 0) {
    res.status(400).json({ error: "Title is required" });
    return;
  }
  if (title.length > 200) {
    res.status(400).json({ error: "Title must be at most 200 characters" });
    return;
  }

  // Validate content size (max 500 KB)
  if (content != null && typeof content === "string" && Buffer.byteLength(content, "utf-8") > 500 * 1024) {
    res.status(400).json({ error: "Content must not exceed 500 KB" });
    return;
  }

  // Validate meta_title (max 160 chars)
  if (meta_title != null && typeof meta_title === "string" && meta_title.length > 160) {
    res.status(400).json({ error: "meta_title must be at most 160 characters" });
    return;
  }

  // Validate meta_description (max 500 chars)
  if (meta_description != null && typeof meta_description === "string" && meta_description.length > 500) {
    res.status(400).json({ error: "meta_description must be at most 500 characters" });
    return;
  }

  // Sanitize HTML content using sanitize-html (Requirements 7.3)
  const sanitizedContent = content != null && typeof content === "string"
    ? sanitizeHtml(content, SANITIZE_CONFIG)
    : "";

  // Upsert the translation
  const translationRecord: Database["public"]["Tables"]["page_translations"]["Insert"] = {
    page_id: id,
    locale,
    title,
    content: sanitizedContent,
    meta_title: meta_title ?? null,
    meta_description: meta_description ?? null,
    updated_at: new Date().toISOString(),
  };

  const { data: translation, error: upsertError } = await ctx.admin
    .from("page_translations")
    .upsert(translationRecord, { onConflict: "page_id,locale" })
    .select("*")
    .single();

  if (upsertError) {
    req.log.error({ error: upsertError }, "Failed to upsert page translation");
    res.status(500).json({ error: "Failed to save translation" });
    return;
  }

  // Update parent page's updated_at timestamp (Requirement 13.3)
  const { error: pageUpdateError } = await ctx.admin
    .from("pages")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", id);

  if (pageUpdateError) {
    req.log.error({ error: pageUpdateError }, "Failed to update parent page updated_at");
    // Non-blocking — translation was saved successfully
  }

  // Write audit log (fire-and-forget — don't block response)
  writeAudit({
    admin: ctx.admin, req,
    actorId: ctx.user.id, action: "upsert_page_translation", entityType: "page_translations", entityId: id as string,
    details: {
      locale,
      title,
      content: content != null ? "(updated)" : undefined,
      meta_title: meta_title ?? undefined,
      meta_description: meta_description ?? undefined,
    },
  });

  res.json(translation);
});
