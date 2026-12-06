import { Router } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";

const router = Router();

router.patch("/admin/comments/:id", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { approved } = req.body;
  const { data, error } = await (ctx.admin as any).from("comments").update({ approved: !!approved }).eq("id", id).select("id");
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

router.delete("/admin/comments/:id", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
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
