import { AddGoodsReceiptLineBody, UpdateGoodsReceiptLineBody } from "@workspace/api-zod";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { auditLabel } from "../../lib/audit-label";
import { sendDbError } from "../../lib/db-error";

const router = Router();

// Bodies come from the OpenAPI spec (generated into @workspace/api-zod).
// Orval emits zod.number() for integer fields, so enforce whole units explicitly for v1 (#408).
export const addReceiptLineSchema = AddGoodsReceiptLineBody.extend({
  quantity: z.number().int().finite().min(1).max(999999),
});
export const updateReceiptLineSchema = UpdateGoodsReceiptLineBody.extend({
  quantity: z.number().int().finite().min(1).max(999999).optional(),
});

/** What add_goods_receipt_line returns. unit_cost leaves the server only for money.view. */
interface AddedLine {
  id: string;
  receipt_id: string;
  variant_id: string;
  quantity: number;
  sort_order: number;
  created_at: string;
  unit_cost: number | null;
  previous_quantity: number | null;
  repeated: boolean;
}

function paramId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

// ─── Add Line to Draft Receipt ───────────────────────────────────────────────
router.post("/admin/receipts/:id/lines", requireTeam, guard("POST /admin/receipts/:id/lines"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const seesCost = can(req, "money.view"); // #538 §9.2: costs need money.view
  const receiptId = paramId(req.params.id);
  const parsed = addReceiptLineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Valid variant_id and positive quantity are required" });
    return;
  }

  const { variant_id, quantity, unit_cost, sort_order, entry_id } = parsed.data;

  // One call finds the line this entry joins, or makes one with its cost. A seller types the invoice cost too
  // (write-only for sellers, S3 AC11); theirs never joins a line, or they could learn the cost already on it.
  const { data, error } = await admin.rpc("add_goods_receipt_line", {
    p_receipt_id: receiptId,
    p_variant_id: variant_id,
    p_quantity: quantity,
    p_unit_cost: unit_cost ?? undefined,
    p_sort_order: sort_order ?? 0,
    p_entry_id: entry_id,
    p_match_cost: seesCost,
  });
  if (error?.code === "P0002") {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }
  if (error || !data) {
    sendDbError(req, res, error ?? new Error("Failed to add receipt line"));
    return;
  }

  const { unit_cost: lineCost, ...line } = data as unknown as AddedLine;
  const joined = line.previous_quantity !== null;
  if (req.user?.id && !line.repeated) {
    writeAudit({
      admin,
      req,
      actorId: req.user.id,
      action: joined ? "update_goods_receipt_line" : "add_goods_receipt_line",
      entityType: "goods_receipt_line",
      entityId: line.id,
      details: {
        receipt_id: receiptId,
        ...(joined ? { previous_quantity: line.previous_quantity } : { variant_id }),
        quantity: line.quantity,
        ...(!joined && typeof unit_cost === "number" ? { unit_cost } : {}),
      },
    });
  }

  res.status(201).json({ ...line, ...(seesCost ? { unit_cost: lineCost } : {}) });
});

// ─── Update Draft Line ───────────────────────────────────────────────────────
router.patch("/admin/receipts/:id/lines/:lineId", requireTeam, guard("PATCH /admin/receipts/:id/lines/:lineId"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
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

  if (unit_cost !== undefined) {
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
        ...(unit_cost !== undefined ? { unit_cost } : {}),
      },
    });
  }

  res.json({ success: true });
});

// ─── Delete Draft Line ───────────────────────────────────────────────────────
router.delete("/admin/receipts/:id/lines/:lineId", requireTeam, guard("DELETE /admin/receipts/:id/lines/:lineId"), async (req: Request, res: Response): Promise<void> => {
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

  // #652: keep the name; the row is gone once the delete succeeds.
  const label = await auditLabel(admin, "goods_receipt_line", lineId);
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
      details: { label, receipt_id: receiptId },
    });
  }
  res.json({ success: true });
});

export default router;
