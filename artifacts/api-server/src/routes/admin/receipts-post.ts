import type { Request, Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { runAuditedRpc } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { router, reverseReceiptSchema, paramId } from "./receipts-shared";

// ─── 6. Post Goods Receipt (Owner or seller) ──────────────────────────────────
// A seller enters and confirms a receipt; cancelling one stays owner only (rules §1).
router.post("/admin/receipts/:id/post", requireTeam, guard("POST /admin/receipts/:id/post"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  // #656 part 2: the receipt posts and its audit line is written in one transaction (run_audited).
  const { data: receipt } = await admin.from("goods_receipts").select("receipt_number").eq("id", id).maybeSingle();
  const { error } = await runAuditedRpc(req, "post_goods_receipt", { p_receipt_id: id, p_actor_id: user.id }, {
    action: "post_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: receipt ? { receipt_number: receipt.receipt_number } : {},
  });

  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ success: true });
});

// ─── 7. Reverse Goods Receipt (Admin Only) ──────────────────────────────────
router.post("/admin/receipts/:id/reverse", requireTeam, guard("POST /admin/receipts/:id/reverse"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);
  const parsed = reverseReceiptSchema.safeParse(req.body ?? {});
  const reason = parsed.success && parsed.data.reason?.trim()
    ? parsed.data.reason.trim()
    : "Clerical error correction";

  const { error } = await runAuditedRpc(req, "reverse_goods_receipt", { p_receipt_id: id, p_actor_id: user.id, p_reason: reason }, {
    action: "reverse_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: { reason },
  });

  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ success: true });
});
