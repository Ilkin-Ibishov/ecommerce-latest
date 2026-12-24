import type { Request, Response } from "express";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { auditLabel } from "../../lib/audit-label";
import { sendDbError } from "../../lib/db-error";
import { router, updateReceiptSchema, paramId } from "./receipts-shared";

// ─── 4. Update Draft Header ──────────────────────────────────────────────────
router.patch("/admin/receipts/:id", requireTeam, guard("PATCH /admin/receipts/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const seesCost = can(req, "money.view"); // #538 §9.2: costs need money.view
  const id = paramId(req.params.id);
  const parsed = updateReceiptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid receipt update" });
    return;
  }

  const { supplier_id, posting_date, reference_note, note, additional_costs } = parsed.data;

  const { data: cur, error: curErr } = await admin
    .from("goods_receipts")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (curErr) {
    sendDbError(req, res, curErr);
    return;
  }
  if (!cur) {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }
  if (cur.status !== "draft") {
    res.status(400).json({ error: "Only draft receipts can be modified" });
    return;
  }

  const updates: {
    updated_at: string;
    supplier_id?: string | null;
    posting_date?: string;
    reference_note?: string | null;
    note?: string | null;
  } = { updated_at: new Date().toISOString() };
  if (supplier_id !== undefined) updates.supplier_id = supplier_id || null;
  if (posting_date) updates.posting_date = posting_date;
  if (reference_note !== undefined) updates.reference_note = reference_note ? reference_note.trim() || null : null;
  if (note !== undefined) updates.note = note ? note.trim() || null : null;

  const { data: updated, error } = await admin
    .from("goods_receipts")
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
    res.status(404).json({ error: "Draft receipt not found" });
    return;
  }

  if (seesCost && additional_costs !== undefined) {
    const costValue = additional_costs ?? 0;
    const { error: costErr } = await admin
      .from("goods_receipt_costs")
      .upsert({ receipt_id: id, additional_costs: costValue }, { onConflict: "receipt_id" });
    if (costErr) {
      sendDbError(req, res, costErr);
      return;
    }
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "update_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: { ...updates, ...(seesCost && additional_costs !== undefined ? { additional_costs } : {}) },
  });
  res.json({
    ...updated,
    ...(seesCost && additional_costs !== undefined ? { additional_costs: additional_costs ?? 0 } : {}),
  });
});

// ─── 5. Delete Draft Receipt ─────────────────────────────────────────────────
router.delete("/admin/receipts/:id", requireTeam, guard("DELETE /admin/receipts/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  const { data: cur, error: curErr } = await admin
    .from("goods_receipts")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (curErr) {
    sendDbError(req, res, curErr);
    return;
  }
  if (!cur) {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }
  if (cur.status !== "draft") {
    res.status(400).json({ error: "Only draft receipts can be discarded" });
    return;
  }

  // #652: keep the name; the row is gone once the delete succeeds.
  const label = await auditLabel(admin, "goods_receipt", id);
  const { data: deleted, error } = await admin
    .from("goods_receipts")
    .delete()
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!deleted || deleted.length === 0) {
    res.status(404).json({ error: "Draft receipt not found" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "delete_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: { label },
  });
  res.json({ success: true });
});
