import type { Database } from "@workspace/supabase-types";
import { requireAdmin } from "../middlewares/requireAdmin";
import { writeAudit } from "../lib/audit";
import { router, SLUG_REGEX } from "./pages-shared";

// ─── Admin Endpoints ─────────────────────────────────────────────────────────

/**
 * GET /api/admin/pages
 * Admin-only — returns ALL pages (including unpublished/drafts) with translations.
 */
router.get("/admin/pages", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const { data: pages, error } = await ctx.admin
    .from("pages")
    .select("id, slug, is_system, published, show_in_header, show_in_footer, sort_order, created_at, updated_at, page_translations(id, locale, title)")
    .order("sort_order", { ascending: true });

  if (error) {
    req.log.error({ error }, "Failed to fetch admin pages");
    res.status(500).json({ error: "Internal server error" });
    return;
  }

  res.json(pages ?? []);
});

/**
 * GET /api/admin/pages/:id
 * Admin-only — returns a single page (draft or published) with full translations.
 */
router.get("/admin/pages/:id", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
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
    req.log.error({ error, pageId: id }, "Failed to fetch admin page");
    res.status(500).json({ error: "Internal server error" });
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
router.post("/admin/pages", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const { slug, title, body, published, sort_order, show_in_header, show_in_footer } = req.body;

  // Validate slug
  if (typeof slug !== "string" || slug.length === 0) {
    res.status(400).json({ error: "Slug is required" });
    return;
  }
  if (slug.length > 100) {
    res.status(400).json({ error: "Slug must be at most 100 characters" });
    return;
  }
  if (!SLUG_REGEX.test(slug)) {
    res.status(400).json({ error: "Slug must match pattern: lowercase alphanumeric segments separated by hyphens" });
    return;
  }

  // Validate title if provided
  if (title != null && typeof title === "string" && title.length > 200) {
    res.status(400).json({ error: "Title must be at most 200 characters" });
    return;
  }

  // Validate body if provided
  if (body != null && typeof body === "string" && body.length > 50000) {
    res.status(400).json({ error: "Body must be at most 50,000 characters" });
    return;
  }

  // Validate sort_order if provided
  if (sort_order != null) {
    const order = Number(sort_order);
    if (!Number.isInteger(order) || order < 0 || order > 999) {
      res.status(400).json({ error: "sort_order must be an integer between 0 and 999" });
      return;
    }
  }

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
