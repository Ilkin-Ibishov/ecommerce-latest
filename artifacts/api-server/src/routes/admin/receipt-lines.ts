import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireStaffOrAdmin } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";

const router = Router();

const addReceiptLineSchema = z.object({
  variant_id: z.string().uuid(),
  quantity: z.number().finite().positive().max(999999),
  unit_cost: z.number().finite().min(0).max(9999999).nullable().optional(),
  sort_order: z.number().int().min(-99999).max(99999).optional(),
});

const updateReceiptLineSchema = z.object({
  quantity: z.number().finite().positive().max(999999).optional(),
  unit_cost: z.number().finite().min(0).max(9999999).optional(),
  sort_order: z.number().int().min(-99999).max(99999).optional(),
});

function paramId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

// ─── Add Line to Draft Receipt ───────────────────────────────────────────────
router.post("/admin/receipts/:id/lines", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const userRole = req.userRole!;
  const receiptId = paramId(req.params.id);
  const parsed = addReceiptLineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Valid variant_id and positive quantity are required" });
    return;
  }

  const { variant_id, quantity, unit_cost, sort_order } = parsed.data;

  const { data: receipt, error: recErr } = await admin
    .from("goods_receipts")
    .select("status")
    .eq("id", receiptId)
    .maybeSingle();
  if (recErr) {
    sendDbError(req, res, recErr);
    return;
  }
  if (!receipt) {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }
  if (receipt.status !== "draft") {
    res.status(400).json({ error: "Receipt is not in draft status" });
    return;
  }

  const { data: line, error } = await admin
    .from("goods_receipt_lines")
    .insert({
      receipt_id: receiptId,
      variant_id,
      quantity,
      sort_order: sort_order ?? 0,
    })
    .select("id, receipt_id, variant_id, quantity, sort_order, created_at")
    .single();

  if (error || !line) {
    sendDbError(req, res, error ?? new Error("Failed to add receipt line"));
    return;
  }

  if (userRole === "admin" && typeof unit_cost === "number") {
    const { error: costErr } = await admin.from("goods_receipt_line_costs").insert({
      line_id: line.id,
      unit_cost,
    });
    if (costErr) {
      await admin
        .from("goods_receipt_lines")
        .delete()
        .eq("id", line.id)
        .eq("receipt_id", receiptId);
      sendDbError(req, res, costErr);
      return;
    }
  }

  if (req.user?.id) {
    writeAudit({
      admin,
      req,
      actorId: req.user.id,
      action: "add_goods_receipt_line",
      entityType: "goods_receipt_line",
      entityId: line.id,
      details: {
        receipt_id: receiptId,
        variant_id,
        quantity,
        ...(userRole === "admin" && typeof unit_cost === "number" ? { unit_cost } : {}),
      },
    });
  }

  res.status(201).json({
    ...line,
    ...(userRole === "admin" ? { unit_cost: unit_cost ?? null } : {}),
  });
});

// ─── Update Draft Line ───────────────────────────────────────────────────────
router.patch("/admin/receipts/:id/lines/:lineId", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const userRole = req.userRole!;
  const receiptId = paramId(req.params.id);
  const lineId = paramId(req.params.lineId);
  const parsed = updateReceiptLineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid line update payload" });
    return;
  }

  const { quantity, unit_cost, sort_order } = parsed.data;

  const { data: receipt, error: recErr } = await admin
    .from("goods_receipts")
    .select("status")
    .eq("id", receiptId)
    .maybeSingle();
  if (recErr) {
    sendDbError(req, res, recErr);
    return;
  }
  if (!receipt) {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }
  if (receipt.status !== "draft") {
    res.status(400).json({ error: "Receipt is not in draft status" });
    return;
  }

  // Scope check: verify the line belongs to this draft receipt before any write
  const { data: existingLine, error: existingErr } = await admin
    .from("goods_receipt_lines")
    .select("id")
    .eq("id", lineId)
    .eq("receipt_id", receiptId)
    .maybeSingle();
  if (existingErr) {
    sendDbError(req, res, existingErr);
    return;
  }
  if (!existingLine) {
    res.status(404).json({ error: "Receipt line not found" });
    return;
  }

  const lineUpdates: { quantity?: number; sort_order?: number } = {};
  if (quantity !== undefined) lineUpdates.quantity = quantity;
  if (sort_order !== undefined) lineUpdates.sort_order = sort_order;

  if (Object.keys(lineUpdates).length > 0) {
    const { data: updated, error } = await admin
      .from("goods_receipt_lines")
      .update(lineUpdates)
      .eq("id", lineId)
      .eq("receipt_id", receiptId)
      .select("id");
    if (error) {
      sendDbError(req, res, error);
      return;
    }
    if (!updated || updated.length === 0) {
      res.status(404).json({ error: "Receipt line not found" });
      return;
    }
  }

  if (userRole === "admin" && unit_cost !== undefined) {
    const { error: costErr } = await admin
      .from("goods_receipt_line_costs")
      .upsert({ line_id: lineId, unit_cost }, { onConflict: "line_id" });
    if (costErr) {
      if (costErr.code) {
        sendDbError(req, res, costErr);
        return;
      }
      req.log?.error?.({ err: costErr }, "Failed to write receipt line cost");
      res.status(400).json({ error: "invalid_input" });
      return;
    }
  }

  if (req.user?.id) {
    writeAudit({
      admin,
      req,
      actorId: req.user.id,
      action: "update_goods_receipt_line",
      entityType: "goods_receipt_line",
      entityId: lineId,
      details: {
        receipt_id: receiptId,
        ...lineUpdates,
        ...(userRole === "admin" && unit_cost !== undefined ? { unit_cost } : {}),
      },
    });
  }

  res.json({ success: true });
});

// ─── Delete Draft Line ───────────────────────────────────────────────────────
router.delete("/admin/receipts/:id/lines/:lineId", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const receiptId = paramId(req.params.id);
  const lineId = paramId(req.params.lineId);

  const { data: receipt, error: recErr } = await admin
    .from("goods_receipts")
    .select("status")
    .eq("id", receiptId)
    .maybeSingle();
  if (recErr) {
    sendDbError(req, res, recErr);
    return;
  }
  if (!receipt) {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }
  if (receipt.status !== "draft") {
    res.status(400).json({ error: "Receipt is not in draft status" });
    return;
  }

  const { data: deleted, error } = await admin
    .from("goods_receipt_lines")
    .delete()
    .eq("id", lineId)
    .eq("receipt_id", receiptId)
    .select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!deleted || deleted.length === 0) {
    res.status(404).json({ error: "Receipt line not found" });
    return;
  }
  if (req.user?.id) {
    writeAudit({
      admin,
      req,
      actorId: req.user.id,
      action: "delete_goods_receipt_line",
      entityType: "goods_receipt_line",
      entityId: lineId,
      details: { receipt_id: receiptId },
    });
  }
  res.json({ success: true });
});

export default router;
