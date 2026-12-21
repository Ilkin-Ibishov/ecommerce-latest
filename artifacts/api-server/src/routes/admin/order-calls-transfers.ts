import { Router, type Request, type Response } from "express";
import { LogOrderCallBody, RecordOrderTransferBody, VoidOrderTransferBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { queueNotification } from "../../lib/notifications";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { storeIdOf } from "../../lib/store-scope";

// S9 (rules §4 and §6, design note s9-manual-orders §3): the call log and "paid, transfer". Staff and owner log calls
// and record transfers; only the owner voids a transfer. The database keeps calls and transfers as written and checks
// the order's status and total; a call that confirms sends the customer the same message as a confirmed status.
const router = Router();

const isQepik = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

router.post("/admin/orders/:id/calls", requireTeam, guard("POST /admin/orders/:id/calls"), async (req: Request, res: Response): Promise<void> => {
  const parsed = LogOrderCallBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const orderId = param(req, "id");
  const db = req.admin!;
  const { outcome, note, confirm } = parsed.data;
  const { data, error } = await db.rpc("log_order_call", {
    p_order: orderId,
    p_actor: req.user!.id,
    p_outcome: outcome,
    p_note: note?.trim() || undefined,
    p_confirm: confirm === true,
  });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to log an order call" });
    return;
  }
  const call = (data ?? {}) as Record<string, unknown>;
  writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: "log_order_call",
    entityType: "order",
    entityId: orderId,
    details: { outcome, confirmed: call.confirmed === true },
  });
  if (call.confirmed === true) {
    const { data: order } = await db.from("orders").select("customer_phone").eq("id", orderId).maybeSingle();
    if (order?.customer_phone) {
      queueNotification({
        type: "status_changed",
        recipient: order.customer_phone,
        payload: { order_id: orderId, status: "phone_verified", old_status: "pending" },
        storeId: storeIdOf(req),
      }).catch(() => {});
    }
  }
  res.status(201).json(call);
});

router.post("/admin/orders/:id/transfers", requireTeam, guard("POST /admin/orders/:id/transfers"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordOrderTransferBody.safeParse(req.body);
  if (!parsed.success || !isQepik(parsed.data.amount)) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const orderId = param(req, "id");
  const db = req.admin!;
  const { data, error } = await db.rpc("record_order_transfer", {
    p_order: orderId,
    p_actor: req.user!.id,
    p_amount: parsed.data.amount,
    p_note: parsed.data.note?.trim() || undefined,
  });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to record an order transfer" });
    return;
  }
  writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: "record_order_transfer",
    entityType: "order",
    entityId: orderId,
    details: { amount: parsed.data.amount },
  });
  res.status(201).json(data);
});

router.post(
  "/admin/orders/:id/transfers/:transferId/void",
  requireTeam,
  guard("POST /admin/orders/:id/transfers/:transferId/void"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = VoidOrderTransferBody.safeParse(req.body);
    if (!parsed.success || parsed.data.reason.trim() === "") {
      res.status(400).json({ error: "void_reason_required" });
      return;
    }
    const orderId = param(req, "id");
    const transferId = param(req, "transferId");
    const db = req.admin!;
    const { data, error } = await db.rpc("void_order_transfer", {
      p_order: orderId,
      p_transfer: transferId,
      p_actor: req.user!.id,
      p_reason: parsed.data.reason.trim(),
    });
    if (error) {
      sendDbError(req, res, error, { logMessage: "Failed to void an order transfer" });
      return;
    }
    writeAudit({
      admin: db,
      req,
      actorId: req.user!.id,
      action: "void_order_transfer",
      entityType: "order",
      entityId: orderId,
      details: { transfer_id: transferId },
    });
    res.json(data);
  },
);

export default router;
