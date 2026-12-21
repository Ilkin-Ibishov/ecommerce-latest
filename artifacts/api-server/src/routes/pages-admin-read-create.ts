import type { z } from "zod";
import type { Database } from "@workspace/supabase-types";
import { CreatePageBody } from "@workspace/api-zod";
import { validate } from "../middlewares/validate";
import { requireTeam, guard } from "../middlewares/requireTeam";
import { writeAudit } from "../lib/audit";
import { router } from "./pages-shared";
import { param } from "../lib/param";
import { sendInternalError } from "../lib/db-error";
import { reportRequestError } from "../lib/observability";

// ─── Admin Endpoints ─────────────────────────────────────────────────────────

/**
 * GET /api/admin/pages
 * Admin-only — returns ALL pages (including unpublished/drafts) with translations.
 */
router.get("/admin/pages", requireTeam, guard("GET /admin/pages"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const { data: pages, error } = await ctx.admin
    .from("pages")
    .select("id, slug, is_system, published, show_in_header, show_in_footer, sort_order, created_at, updated_at, page_translations(id, locale, title)")
    .order("sort_order", { ascending: true });

  if (error) {
    sendInternalError(req, res, { error }, "Failed to fetch admin pages");
    return;
  }

  res.json(pages ?? []);
});

/**
 * GET /api/admin/pages/:id
 * Admin-only — returns a single page (draft or published) with full translations.
 */
router.get("/admin/pages/:id", requireTeam, guard("GET /admin/pages/:id"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = param(req, "id");
  if (!id) {
    res.status(400).json({ error: "Invalid page id" });
    return;
  }

  const { data: page, error } = await ctx.admin
    .from("pages")
    .select(
      "id, slug, is_system, published, show_in_header, show_in_footer, sort_order, created_at, updated_at, page_translations(id, locale, title, content, meta_title, meta_description)",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    if (error.code === "22P02") {
      res.status(404).json({ error: "Page not found" });
      return;
    }
    sendInternalError(req, res, { error, pageId: id }, "Failed to fetch admin page");
    return;
  }

  if (!page) {
    res.status(404).json({ error: "Page not found" });
    return;
  }

  res.json(page);
});

/**
 * POST /api/admin/pages
 * Admin-only — create a new page.
 * Validates slug format, uniqueness, title length, body length, and sort_order range.
 */
router.post("/admin/pages", requireTeam, guard("POST /admin/pages"), validate(CreatePageBody), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  // Slug format, title/body length and sort_order range are checked by CreatePageBody.
  const { slug, published, sort_order, show_in_header, show_in_footer } = req.validatedBody as z.infer<typeof CreatePageBody>;

  // Check slug uniqueness
  const { data: existing } = await ctx.admin
    .from("pages")
    .select("id")
    .eq("slug", slug)
    .single();

  if (existing) {
    res.status(409).json({ error: "Slug already in use" });
    return;
  }

  // Build page record
  const pageRecord: Database["public"]["Tables"]["pages"]["Insert"] = {
    slug,
    published: published === true,
    show_in_header: show_in_header === true,
    show_in_footer: show_in_footer === true,
    sort_order: sort_order != null ? Number(sort_order) : 0,
  };

  const { data: newPage, error: createError } = await ctx.admin
    .from("pages")
    .insert(pageRecord)
    .select("*")
    .single();

  if (createError) {
    req.log.error({ error: createError }, "Failed to create page");
    // Check if it's a unique constraint violation from the DB level
    if (createError.code === "23505") {
      res.status(409).json({ error: "Slug already in use" });
      return;
    }
    reportRequestError(req, createError, "Failed to create page");
    res.status(500).json({ error: "Failed to create page" });
    return;
  }

  // Write audit log (fire-and-forget — don't block response)
  writeAudit({
    admin: ctx.admin, req,
    actorId: ctx.user.id, action: "create_page", entityType: "pages", entityId: newPage.id,
    details: {
      slug,
      published: pageRecord.published,
      sort_order: pageRecord.sort_order,
      show_in_header: pageRecord.show_in_header,
      show_in_footer: pageRecord.show_in_footer,
    },
  });

  res.status(201).json(newPage);
});
