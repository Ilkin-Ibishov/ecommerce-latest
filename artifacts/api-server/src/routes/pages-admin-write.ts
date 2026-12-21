import type { z } from "zod";
import type { Database, Json } from "@workspace/supabase-types";
import { UpdatePageBody } from "@workspace/api-zod";
import { validate } from "../middlewares/validate";
import { requireTeam, guard } from "../middlewares/requireTeam";
import { writeAudit } from "../lib/audit";
import { router } from "./pages-shared";
import { param } from "../lib/param";
import { reportRequestError } from "../lib/observability";

/**
 * PATCH /api/admin/pages/:id
 * Admin-only — update page metadata (published, sort_order, show_in_header, show_in_footer, slug).
 * Updates updated_at via DB trigger.
 */
router.patch("/admin/pages/:id", requireTeam, guard("PATCH /admin/pages/:id"), validate(UpdatePageBody), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const body = req.validatedBody as z.infer<typeof UpdatePageBody>;
  const rawId = param(req, "id");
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
  // Format, length and range checks live in UpdatePageBody.
  if (body.slug != null) {
    const slug = body.slug;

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
  if (body.published != null) {
    updates.published = body.published === true;
    changes.published = updates.published;
  }

  // Handle sort_order
  if (body.sort_order != null) {
    updates.sort_order = body.sort_order;
    changes.sort_order = body.sort_order;
  }

  // Handle show_in_header
  if (body.show_in_header != null) {
    updates.show_in_header = body.show_in_header === true;
    changes.show_in_header = updates.show_in_header;
  }

  // Handle show_in_footer
  if (body.show_in_footer != null) {
    updates.show_in_footer = body.show_in_footer === true;
    changes.show_in_footer = updates.show_in_footer;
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
    reportRequestError(req, updateError, "Failed to update page");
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
router.delete("/admin/pages/:id", requireTeam, guard("DELETE /admin/pages/:id"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const rawId = param(req, "id");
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
    reportRequestError(req, deleteError, "Failed to delete page");
    res.status(500).json({ error: "Failed to delete page" });
    return;
  }

  // Write audit log (fire-and-forget — don't block response)
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "delete_page", entityType: "pages", entityId: id as string, details: { slug: page.slug } });

  res.status(204).send();
});
