import type { Request, Response } from "express";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { requireStaffOrAdmin } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { router, ReceiptsRpcClient, reverseReceiptSchema, paramId } from "./receipts-shared";

// ─── 6. Post Goods Receipt (Owner or seller) ──────────────────────────────────
// A seller enters and confirms a receipt; cancelling one stays owner only (rules §1).
router.post("/admin/receipts/:id/post", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  const rpcClient = admin as unknown as ReceiptsRpcClient;
  const { error } = await rpcClient.rpc("post_goods_receipt", {
    p_receipt_id: id,
    p_actor_id: user.id,
  });

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const { data: receipt } = await admin.from("goods_receipts").select("receipt_number").eq("id", id).maybeSingle();
  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "post_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: receipt ? { receipt_number: receipt.receipt_number } : {},
  });
  res.json({ success: true });
});

// ─── 7. Reverse Goods Receipt (Admin Only) ──────────────────────────────────
router.post("/admin/receipts/:id/reverse", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);
  const parsed = reverseReceiptSchema.safeParse(req.body ?? {});
  const reason = parsed.success && parsed.data.reason?.trim()
    ? parsed.data.reason.trim()
    : "Clerical error correction";

  const rpcClient = admin as unknown as ReceiptsRpcClient;
  const { error } = await rpcClient.rpc("reverse_goods_receipt", {
    p_receipt_id: id,
    p_actor_id: user.id,
    p_reason: reason,
  });

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "reverse_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: { reason },
  });
  res.json({ success: true });
});
