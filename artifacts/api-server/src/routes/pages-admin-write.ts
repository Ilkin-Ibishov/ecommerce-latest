import type { Database, Json } from "@workspace/supabase-types";
import { requireAdmin } from "../middlewares/requireAdmin";
import { writeAudit } from "../lib/audit";
import { router, SLUG_REGEX } from "./pages-shared";

/**
 * PATCH /api/admin/pages/:id
 * Admin-only — update page metadata (published, sort_order, show_in_header, show_in_footer, slug).
 * Updates updated_at via DB trigger.
 */
router.patch("/admin/pages/:id", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = rawId;

  // Fetch existing page
  const { data: existingPage, error: fetchError } = await ctx.admin
    .from("pages")
    .select("*")
    .eq("id", id)
    .single();

  if (fetchError || !existingPage) {
    res.status(404).json({ error: "Page not found" });
    return;
  }

  const updates: Database["public"]["Tables"]["pages"]["Update"] = {};
  const changes: Record<string, Json | undefined> = {};

  // Handle slug update
  if (req.body.slug != null) {
    const slug = req.body.slug;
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

    // Check uniqueness if slug is changing
    if (slug !== existingPage.slug) {
      const { data: slugExists } = await ctx.admin
        .from("pages")
        .select("id")
        .eq("slug", slug)
        .neq("id", id)
        .single();

      if (slugExists) {
        res.status(409).json({ error: "Slug already in use" });
        return;
      }
    }
    updates.slug = slug;
    changes.slug = slug;
  }

  // Handle published
  if (req.body.published != null) {
    updates.published = req.body.published === true;
    changes.published = updates.published;
  }

  // Handle sort_order
  if (req.body.sort_order != null) {
    const order = Number(req.body.sort_order);
    if (!Number.isInteger(order) || order < 0 || order > 999) {
      res.status(400).json({ error: "sort_order must be an integer between 0 and 999" });
      return;
    }
    updates.sort_order = order;
    changes.sort_order = order;
  }

  // Handle show_in_header
  if (req.body.show_in_header != null) {
    updates.show_in_header = req.body.show_in_header === true;
    changes.show_in_header = updates.show_in_header;
  }

  // Handle show_in_footer
  if (req.body.show_in_footer != null) {
    updates.show_in_footer = req.body.show_in_footer === true;
    changes.show_in_footer = updates.show_in_footer;
  }

  // Handle title validation (if passed for metadata purposes)
  if (req.body.title != null) {
    if (typeof req.body.title === "string" && req.body.title.length > 200) {
      res.status(400).json({ error: "Title must be at most 200 characters" });
      return;
    }
  }

  // Handle body validation (if passed for metadata purposes)
  if (req.body.body != null) {
    if (typeof req.body.body === "string" && req.body.body.length > 50000) {
      res.status(400).json({ error: "Body must be at most 50,000 characters" });
      return;
    }
  }

  if (Object.keys(updates).length === 0) {
    // No recognized updates — return existing page unchanged
    res.json(existingPage);
    return;
  }

  // Set updated_at explicitly to ensure it updates in the same logical operation
  updates.updated_at = new Date().toISOString();

  const { data: updatedPage, error: updateError } = await ctx.admin
    .from("pages")
    .update(updates)
    .eq("id", id)
    .select("*")
    .single();

  if (updateError) {
    req.log.error({ error: updateError }, "Failed to update page");
    if (updateError.code === "23505") {
      res.status(409).json({ error: "Slug already in use" });
      return;
    }
    res.status(500).json({ error: "Failed to update page" });
    return;
  }

  // Write audit log (fire-and-forget — don't block response)
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "update_page", entityType: "pages", entityId: id as string, details: changes });

  res.json(updatedPage);
});

/**
 * DELETE /api/admin/pages/:id
 * Admin-only — delete a page. Rejects deletion of system pages (is_system = true).
 */
router.delete("/admin/pages/:id", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = rawId;

  // Fetch the page to check if it's a system page
  const { data: page, error: fetchError } = await ctx.admin
    .from("pages")
    .select("id, slug, is_system")
    .eq("id", id)
    .single();

  if (fetchError || !page) {
    res.status(404).json({ error: "Page not found" });
    return;
  }

  if (page.is_system) {
    res.status(400).json({ error: "System pages cannot be deleted" });
    return;
  }

  const { error: deleteError } = await ctx.admin
    .from("pages")
    .delete()
    .eq("id", id);

  if (deleteError) {
    req.log.error({ error: deleteError }, "Failed to delete page");
    res.status(500).json({ error: "Failed to delete page" });
    return;
  }

  // Write audit log (fire-and-forget — don't block response)
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "delete_page", entityType: "pages", entityId: id as string, details: { slug: page.slug } });

  res.status(204).send();
});
