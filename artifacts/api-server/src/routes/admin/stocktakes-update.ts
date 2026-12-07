import type { Request, Response } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { requireStaffOrAdmin } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { router, updateStocktakeSchema, paramId } from "./stocktakes-shared";

// ─── 4. Update Header (R2: posting_date owner-only) ──────────────────────────
router.patch("/admin/stocktakes/:id", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const userRole = req.userRole!;
  const id = paramId(req.params.id);
  const parsed = updateStocktakeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid stocktake update" });
    return;
  }

  const { title, notes, posting_date } = parsed.data;
  const { data: st, error: stErr } = await admin
    .from("stocktakes")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (stErr) {
    sendDbError(req, res, stErr);
    return;
  }
  if (!st) {
    res.status(404).json({ error: "Stocktake not found" });
    return;
  }
  if (st.status !== "draft") {
    res.status(400).json({ error: `Cannot modify a ${st.status} stocktake` });
    return;
  }

  const updates: {
    updated_at: string;
    title?: string;
    notes?: string | null;
    posting_date?: string | null;
  } = { updated_at: new Date().toISOString() };
  if (title !== undefined) updates.title = title;
  if (notes !== undefined) updates.notes = notes ? notes.trim() || null : null;
  if (posting_date !== undefined) {
    if (userRole !== "admin") {
      res.status(403).json({ error: "Forbidden: posting_date is owner-writable only" });
      return;
    }
    updates.posting_date = posting_date;
  }

  const { data: updated, error } = await admin
    .from("stocktakes")
    .update(updates)
    .eq("id", id)
    .eq("status", "draft")
    .select()
    .maybeSingle();
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!updated) {
    res.status(404).json({ error: "Draft stocktake not found" });
    return;
  }
  if (req.user?.id) {
    writeAudit({
      admin,
      req,
      actorId: req.user.id,
      action: "update_stocktake",
      entityType: "stocktake",
      entityId: id,
      details: updates,
    });
  }
  res.json(updated);
});

// ─── 5. Discard Draft Stocktake ───────────────────────────────────────────────
router.delete("/admin/stocktakes/:id", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  const { data: cur, error: curErr } = await admin
    .from("stocktakes")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (curErr) {
    sendDbError(req, res, curErr);
    return;
  }
  if (!cur) {
    res.status(404).json({ error: "Stocktake not found" });
    return;
  }
  if (cur.status !== "draft") {
    res.status(409).json({ error: "Only draft stocktakes can be discarded" });
    return;
  }

  const { data: deleted, error } = await admin
    .from("stocktakes")
    .delete()
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!deleted || deleted.length === 0) {
    res.status(409).json({ error: "Only draft stocktakes can be discarded" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "delete_stocktake",
    entityType: "stocktake",
    entityId: id,
    details: {},
  });
  res.json({ success: true });
});
