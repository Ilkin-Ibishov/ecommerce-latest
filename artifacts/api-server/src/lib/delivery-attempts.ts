import type { Request, Response } from "express";
import { RecordDeliveryAttemptBody } from "@workspace/api-zod";
import { writeAudit } from "./audit";
import { sendDbError } from "./db-error";
import { queueNotification } from "./notifications";

/**
 * #496 (FR-05): records a failed delivery attempt for the courier route and the admin route alike. The database checks
 * who may record it, the reason, the next day and that the order is on its way, and moves it to delivery_failed.
 * The owner sees it in the admin notification centre; WhatsApp is sent only when
 * the store setting delivery_failed_owner_whatsapp is explicitly "true" (#615 Part D).
 */
export async function recordDeliveryAttempt(req: Request, res: Response, orderId: string, by: "courier" | "staff"): Promise<void> {
  const parsed = RecordDeliveryAttemptBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { reason, note, next_delivery_date } = parsed.data;
  const db = req.admin!;
  const { data, error } = await db.rpc("record_delivery_attempt", {
    p_order: orderId,
    p_reason: reason,
    p_actor: req.user!.id,
    ...(note !== undefined && note.trim() !== "" ? { p_note: note } : {}),
    ...(next_delivery_date !== undefined ? { p_next_date: next_delivery_date } : {}),
  });
  if (error) {
    if (error.code === "ST050" || error.code === "22P02") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (error.code === "42501") {
      res.status(403).json({ error: "not_your_delivery", code: "DL030" });
      return;
    }
    // A date that matches the pattern but does not exist (2026-02-31) is refused by Postgres as 22008.
    if (error.code === "22007" || error.code === "22008") {
      res.status(400).json({ error: "next_date_out_of_range" });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to record a delivery attempt" });
    return;
  }
  const result = (data ?? {}) as { attempt_no?: number; max_attempts?: number };
  writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: "record_delivery_attempt",
    entityType: "order",
    entityId: orderId,
    details: { reason, attempt_no: result.attempt_no ?? null, next_delivery_date: next_delivery_date ?? null, by },
  });
  await tellOwner(req, orderId, result.attempt_no ?? 1, reason);
  res.json({ attempt_no: result.attempt_no ?? 1, max_attempts: result.max_attempts ?? 3 });
}

async function tellOwner(req: Request, orderId: string, attemptNo: number, reason: string): Promise<void> {
  try {
    const db = req.admin!;
    const { data: setting } = await db.from("store_settings").select("value").eq("key", "delivery_failed_owner_whatsapp").maybeSingle();
    if (setting?.value !== "true") return;
    const { data: owner } = await db.from("users").select("phone").eq("role", "admin").not("phone", "is", null).limit(1).maybeSingle();
    if (!owner?.phone) return;
    queueNotification({
      storeId: db.storeId,
      type: "owner_delivery_failed",
      recipient: owner.phone,
      payload: { order_id: orderId, attempt_no: attemptNo, reason },
    }).catch(() => {});
  } catch {
    // The attempt is recorded; a notice that cannot be sent does not undo it.
  }
}
