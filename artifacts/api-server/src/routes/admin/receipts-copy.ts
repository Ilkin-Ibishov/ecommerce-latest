import type { Request, Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { router, paramId } from "./receipts-shared";

// ─── 8. New Draft From a Reversed Receipt ────────────────────────────────────
// A confirmed receipt is never edited (rules §3): it is reversed, and this gives its lines back as a draft. The costs
// are copied inside the database, so someone without money.view can do it and never reads one.
router.post("/admin/receipts/:id/copy", requireTeam, guard("POST /admin/receipts/:id/copy"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  const { data, error } = await admin.rpc("copy_reversed_goods_receipt", { p_receipt_id: id, p_actor_id: user.id });
  if (error?.code === "P0002") {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }
  if (error || !data) {
    sendDbError(req, res, error ?? new Error("Failed to copy goods receipt"));
    return;
  }

  // One draft per reversed receipt: a second press answers with the first one.
  const copy = data as unknown as { id: string; receipt_number: string; created: boolean };
  if (copy.created) {
    writeAudit({
      admin,
      req,
      actorId: user.id,
      action: "copy_goods_receipt",
      entityType: "goods_receipt",
      entityId: copy.id,
      details: { copied_from_id: id, receipt_number: copy.receipt_number },
    });
  }
  res.status(copy.created ? 201 : 200).json(copy);
});
