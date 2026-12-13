import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { AdjustStockBody } from "@workspace/api-zod";
import { writeAudit } from "../lib/audit";
import { router, requireStaffOrAdmin } from "./inventory-shared";
import { ownerOnly } from "../middlewares/requireStaffOrAdmin";
import { sendDbError } from "../lib/db-error";
import { resolveAdjustTarget, VALID_REASONS } from "../services/stock-adjust";
import { idForAttempt, isDuplicateOf, readIdempotencyKey } from "../lib/idempotency";

// ─── 4. Stock Adjustment via Movement Ledger ──────────────────
// Owner only. A manual correction or a write-off; receipts, returns, stocktakes and sales have their own documents.
// posting_date, transaction_id and correlation_id from the client are ignored: the database sets them, so a
// movement cannot be backdated or attached to another document's transaction.
// An optional Idempotency-Key makes a retry return the first result instead of posting twice (AR-13).
router.post("/admin/stock/adjust", requireStaffOrAdmin, ownerOnly, async (req: Request, res: Response) => {
  const admin = req.admin!;
  const user = req.user!;
  const idem = readIdempotencyKey(req);
  if (!idem.ok) return res.status(idem.status).json(idem.body);
  const parsed = AdjustStockBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
  const body = parsed.data;
  const { reason, note } = body;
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

  if (reason === "damage_write_off" && quantity_delta > 0) {
    return res.status(400).json({ error: "A write-off takes stock off: quantity_delta must be negative" });
  }

  const movementId = idem.key ? idForAttempt("stock_adjust", req.storeId ?? "", user.id, idem.key) : undefined;
  const replay = async (): Promise<Response | null> => {
    if (!movementId) return null;
    const { data: prior } = await admin
      .from("stock_movements")
      .select("variant_id, quantity_delta, reason")
      .eq("id", movementId)
      .maybeSingle();
    if (!prior) return null;
    if (prior.variant_id !== variant_id || Number(prior.quantity_delta) !== quantity_delta || prior.reason !== reason) {
      return res.status(409).json({ error: "idempotency_conflict" });
    }
    const { data: v } = await admin.from("product_variants").select("on_hand").eq("id", variant_id).single();
    return res.json({ success: true, on_hand: Number(v?.on_hand ?? 0), replayed: true });
  };
  const replayed = await replay();
  if (replayed) return replayed;

  const movementRow: Record<string, unknown> = {
    ...(movementId ? { id: movementId } : {}),
    variant_id,
    quantity_delta,
    reason,
    reference_type: "manual",
    transaction_id: randomUUID(),
    actor_id: user.id,
    note: note || null,
  };

  const { error } = await (admin as any).from("stock_movements").insert(movementRow);

  if (error) {
    if (isDuplicateOf(error, "stock_movements_pkey")) {
      const again = await replay();
      if (again) return again;
    }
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
