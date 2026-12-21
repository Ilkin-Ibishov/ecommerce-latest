import sanitizeHtml from "sanitize-html";
import { UpsertPageTranslationBody } from "@workspace/api-zod";
import type { Database } from "@workspace/supabase-types";
import { requireTeam, guard } from "../middlewares/requireTeam";
import { writeAudit } from "../lib/audit";
import { router, SUPPORTED_LOCALES, SANITIZE_CONFIG, type Locale } from "./pages-shared";
import { param } from "../lib/param";
import { reportRequestError } from "../lib/observability";
import { zodErrorText } from "../lib/zod-error";

/**
 * PUT /api/admin/pages/:id/translations/:locale
 * Admin-only — upsert a page translation for the given locale.
 * Validates title, content size, meta_title, meta_description.
 */
router.put("/admin/pages/:id/translations/:locale", requireTeam, guard("PUT /admin/pages/:id/translations/:locale"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const rawId = param(req, "id");
  const rawLocale = param(req, "locale");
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

  const parsed = UpsertPageTranslationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  // Title and meta lengths are checked by the schema; the byte limit below stays here.
  const { title, content, meta_title, meta_description } = parsed.data;

  // Validate content size (max 500 KB)
  if (content != null && typeof content === "string" && Buffer.byteLength(content, "utf-8") > 500 * 1024) {
    res.status(400).json({ error: "Content must not exceed 500 KB" });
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
    reportRequestError(req, upsertError, "Failed to save translation");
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
