import { Router } from "express";
import type { z } from "zod";
import { ListAdminCommentsQueryParams } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { validate } from "../../middlewares/validate";
import { UpdateCommentSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { escapeIlike } from "../../lib/pagination";
import { zodErrorText } from "../../lib/zod-error";

const router = Router();
const PAGE_SIZE = 50;

// S12 review moderation. Waiting: never moderated (moderated_at null). Approved: shown on the product page.
// Hidden: moderated and not approved. Owners and sellers approve or hide (roles-and-permissions.md §2); only the
// owner deletes. A review's text and rating are never edited (trigger trg_comments_never_edited).
router.get("/admin/comments", requireTeam, guard("GET /admin/comments"), async (req, res): Promise<void> => {
  const parsed = ListAdminCommentsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  const { status, page, q } = parsed.data;
  let query = req.admin!
    .from("comments")
    .select(
      "id, product_id, user_id, content, rating, approved, moderated_at, created_at, users(full_name), products(slug, product_translations(lang_code, title))",
      { count: "exact" },
    );
  const text = q?.trim();
  if (text) query = query.ilike("content", `%${escapeIlike(text)}%`);
  if (status === "pending") query = query.is("moderated_at", null);
  else if (status === "approved") query = query.eq("approved", true);
  else query = query.eq("approved", false).not("moderated_at", "is", null);
  const from = (page - 1) * PAGE_SIZE;
  const { data, count, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + PAGE_SIZE - 1);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ items: data ?? [], total: count ?? 0 });
});

router.patch("/admin/comments/:id", requireTeam, guard("PATCH /admin/comments/:id"), validate(UpdateCommentSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = param(req, "id");
  const { approved } = req.validatedBody as z.infer<typeof UpdateCommentSchema>;
  const { data, error } = await ctx.admin
    .from("comments")
    .update({ approved, moderated_at: new Date().toISOString(), moderated_by: ctx.user.id })
    .eq("id", id)
    .select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!data?.length) {
    res.status(404).json({ error: "Comment not found" });
    return;
  }
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "moderate_comment", entityType: "comment", entityId: id, details: { approved } });
  res.json({ success: true });
});

router.delete("/admin/comments/:id", requireTeam, guard("DELETE /admin/comments/:id"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = param(req, "id");
  const { data, error } = await (ctx.admin as any).from("comments").delete().eq("id", id).select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!data?.length) {
    res.status(404).json({ error: "Comment not found" });
    return;
  }
  writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "delete_comment", entityType: "comment", entityId: id, details: {} });
  res.json({ success: true });
});

export default router;
