import type { Request, Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { auditLabel } from "../../lib/audit-label";
import { sendDbError } from "../../lib/db-error";
import { router, updateStocktakeSchema, postingDateProbe, paramId } from "./stocktakes-shared";

// ─── 4. Update Header (S4: nobody types a posting date) ─────────────────────
router.patch("/admin/stocktakes/:id", requireTeam, guard("PATCH /admin/stocktakes/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const id = paramId(req.params.id);
  if (postingDateProbe.safeParse(req.body).data === true) {
    res.status(400).json({ error: "posting_date_not_allowed", code: "ST081" });
    return;
  }
  const parsed = updateStocktakeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid stocktake update" });
    return;
  }

  const { title, notes } = parsed.data;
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
  } = { updated_at: new Date().toISOString() };
  if (title !== undefined) updates.title = title;
  if (notes !== undefined) updates.notes = notes ? notes.trim() || null : null;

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
router.delete("/admin/stocktakes/:id", requireTeam, guard("DELETE /admin/stocktakes/:id"), async (req: Request, res: Response): Promise<void> => {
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

  // #652: keep the name; the row is gone once the delete succeeds.
  const label = await auditLabel(admin, "stocktake", id);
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
    details: { label },
  });
  res.json({ success: true });
});
