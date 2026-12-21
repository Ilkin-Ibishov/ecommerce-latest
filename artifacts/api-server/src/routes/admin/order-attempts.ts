import { Router, type Request, type Response } from "express";
import { CancelFailedDeliveryBody, RedeliverOrderBody } from "@workspace/api-zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { recordDeliveryAttempt } from "../../lib/delivery-attempts";
import { param } from "../../lib/param";

// #496 (FR-05, FR-06, BR-15, Q-11): failed delivery attempts on the order page. Sellers record an attempt (a service or
// post order the service brought back, or one they carried) and send a failed order again; after the store's limit of
// attempts only the owner sends it again. The owner cancels a failed order and says who caused it.
const router = Router();

function notFound(code: string | undefined): boolean {
  return code === "ST050" || code === "42501" || code === "22P02";
}

router.get("/admin/orders/:id/attempts", requireTeam, guard("GET /admin/orders/:id/attempts"), async (req: Request, res: Response): Promise<void> => {
  const orderId = param(req, "id");
  const db = req.admin!;
  const [attempts, cancel, limit] = await Promise.all([
    db.from("order_delivery_attempts")
      .select("attempt_no, reason, note, next_delivery_date, actor_id, created_at")
      .eq("order_id", orderId)
      .order("attempt_no"),
    db.from("order_failed_cancels")
      .select("fault, paid_by_transfer, kept_fee, refund_due, reason, created_at")
      .eq("order_id", orderId)
      .maybeSingle(),
    db.rpc("delivery_max_attempts", { p_store_id: db.storeId }),
  ]);
  const error = attempts.error ?? cancel.error ?? limit.error;
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to read the delivery attempts" });
    return;
  }
  const money = (n: unknown) => Number(n ?? 0);
  res.json({
    max_attempts: Number(limit.data ?? 3),
    attempts: attempts.data ?? [],
    // The refund decision is money: money.view sees the amounts, anyone else that the order was cancelled (#538).
    failed_cancel: cancel.data
      ? (can(req, "money.view")
        ? { ...cancel.data, paid_by_transfer: money(cancel.data.paid_by_transfer), kept_fee: money(cancel.data.kept_fee), refund_due: money(cancel.data.refund_due) }
        : { fault: cancel.data.fault, created_at: cancel.data.created_at })
      : null,
  });
});

router.post("/admin/orders/:id/attempts", requireTeam, guard("POST /admin/orders/:id/attempts"), async (req: Request, res: Response): Promise<void> => {
  await recordDeliveryAttempt(req, res, param(req, "id"), "staff");
});

router.post("/admin/orders/:id/redeliver", requireTeam, guard("POST /admin/orders/:id/redeliver"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RedeliverOrderBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const orderId = param(req, "id");
  const { next_delivery_date } = parsed.data;
  const { error } = await req.admin!.rpc("redeliver_order", {
    p_order: orderId,
    p_actor: req.user!.id,
    ...(next_delivery_date !== undefined ? { p_next_date: next_delivery_date } : {}),
  });
  if (error) {
    if (notFound(error.code)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    // A date that matches the pattern but does not exist (2026-02-31) is refused by Postgres as 22008.
    if (error.code === "22007" || error.code === "22008") {
      res.status(400).json({ error: "next_date_out_of_range" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to send a failed order again" });
    return;
  }
  writeAudit({
    admin: req.admin!,
    req,
    actorId: req.user!.id,
    action: "redeliver_order",
    entityType: "order",
    entityId: orderId,
    details: { next_delivery_date: next_delivery_date ?? null },
  });
  res.json({ success: true });
});

router.post("/admin/orders/:id/failed-cancel", requireTeam, guard("POST /admin/orders/:id/failed-cancel"), async (req: Request, res: Response): Promise<void> => {
  const parsed = CancelFailedDeliveryBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const orderId = param(req, "id");
  const { fault, reason } = parsed.data;
  const { data, error } = await req.admin!.rpc("cancel_failed_delivery", {
    p_order: orderId,
    p_fault: fault,
    p_actor: req.user!.id,
    ...(reason !== undefined && reason.trim() !== "" ? { p_reason: reason } : {}),
  });
  if (error) {
    if (notFound(error.code)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to cancel a failed order" });
    return;
  }
  const result = (data ?? {}) as { paid_by_transfer?: number; kept_fee?: number; refund_due?: number };
  writeAudit({
    admin: req.admin!,
    req,
    actorId: req.user!.id,
    action: "cancel_failed_delivery",
    entityType: "order",
    entityId: orderId,
    details: { fault, reason: reason ?? null, kept_fee: result.kept_fee ?? 0, refund_due: result.refund_due ?? 0 },
  });
  res.json({
    fault,
    paid_by_transfer: Number(result.paid_by_transfer ?? 0),
    kept_fee: Number(result.kept_fee ?? 0),
    refund_due: Number(result.refund_due ?? 0),
  });
});

export default router;
