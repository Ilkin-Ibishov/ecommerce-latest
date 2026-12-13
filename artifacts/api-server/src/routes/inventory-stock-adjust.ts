import type { Request, Response } from "express";
import { AdjustStockBody } from "@workspace/api-zod";
import { writeAudit } from "../lib/audit";
import { router, requireStaffOrAdmin } from "./inventory-shared";
import { sendDbError } from "../lib/db-error";
import { resolveAdjustTarget, VALID_REASONS, ADMIN_ONLY_REASONS } from "../services/stock-adjust";

// ─── 4. Stock Adjustment via Movement Ledger ──────────────────
router.post("/admin/stock/adjust", requireStaffOrAdmin, async (req: Request, res: Response) => {
  const admin = req.admin!;
  const user = req.user!;
  const userRole = req.userRole;
  const parsed = AdjustStockBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
  const body = parsed.data;
  const { reason, note, posting_date, transaction_id, correlation_id } = body;
  const target = await resolveAdjustTarget(admin as any, body);
  if (!target.ok) return res.status(target.status).json(target.body);
  const variant_id = target.variantId;
  const quantity_delta = target.quantityDelta;

  if (!variant_id || typeof quantity_delta !== "number" || quantity_delta === 0) {
    return res.status(400).json({ error: "variant_id (or valid barcode) and non-zero numeric quantity_delta are required" });
  }

  if (!VALID_REASONS.includes(reason)) {
    return res.status(400).json({ error: `Invalid reason. Allowed: ${VALID_REASONS.join(", ")}` });
  }

  // F5: Restrict opening_balance and stocktake_correction to admin role only
  if (ADMIN_ONLY_REASONS.includes(reason) && userRole !== "admin") {
    return res.status(403).json({
      error: `Reason '${reason}' is reserved for administrator role only`,
    });
  }

  // A1, A2: Set posting_date, transaction_id, correlation_id on movement row
  const movementRow: Record<string, unknown> = {
    variant_id,
    quantity_delta,
    reason,
    reference_type: "manual",
    actor_id: user.id,
    note: note || null,
      };
  if (posting_date) movementRow.posting_date = posting_date;
  if (transaction_id) movementRow.transaction_id = transaction_id;
  if (correlation_id) movementRow.correlation_id = correlation_id;

  const { error } = await (admin as any).from("stock_movements").insert(movementRow);

  if (error) {
    if ((error as any).code === "ST001") {
      return res.status(409).json({ error: "Insufficient stock" });
    }
    return sendDbError(req, res, error);
  }

  const { data: updatedVariant } = await (admin as any)
    .from("product_variants")
    .select("id, on_hand")
    .eq("id", variant_id)
    .single();

  writeAudit({ admin, req, actorId: user.id, action: "adjust_stock_movement", entityType: "product_variant", entityId: String(variant_id), details: body });
  return res.json({ success: true, on_hand: Number(updatedVariant?.on_hand ?? 0) });
});
