import type { Request, Response } from "express";
import type { StoreDb } from "../../lib/store-db";
import { queueNotification } from "../../lib/notifications";
import { writeAudit } from "../../lib/audit";
import { captureServerEvent } from "../../lib/posthog";

// What PATCH /admin/orders/:id/status (orders-status.ts) does once the database has taken the change (#914).

export type AcceptedStatusChange = {
  orderId: string;
  actorId: string;
  oldStatus: string;
  status: string;
  restockedCount: number;
  cancelReason?: string;
};

/** The audit rows and the analytics event of a status change the database accepted. */
export function recordOrderStatusChange(req: Request, admin: StoreDb, change: AcceptedStatusChange): void {
  const { orderId, actorId, oldStatus, status, restockedCount, cancelReason } = change;
  if (restockedCount > 0) {
    writeAudit({
      admin,
      req,
      actorId,
      action: "cancel_restock",
      entityType: "order",
      entityId: orderId,
      details: {
        old_status: oldStatus,
        status,
        restocked_count: restockedCount,
      },
    });
  }

  writeAudit({
    admin,
    req,
    actorId,
    action: "update_order_status",
    entityType: "order",
    entityId: orderId,
    details: { old_status: oldStatus, status, ...(cancelReason?.trim() ? { cancel_reason: cancelReason.trim() } : {}) },
  });
  captureServerEvent({
    distinctId: actorId,
    event: "order_status_changed",
    storeId: req.store?.id,
    properties: { order_id: orderId, from_status: oldStatus, to_status: status },
  });
}

export type StatusAnswer = {
  status: string | undefined;
  oldStatus: string | null;
  currentFee: number | null;
  currentTotal: number | null;
};

/** Reads the order back, tells the customer when it shipped, and answers with the order's fee and total. */
export async function answerOrderStatus(
  res: Response,
  admin: StoreDb,
  orderId: string,
  answer: StatusAnswer,
): Promise<void> {
  const { status, oldStatus } = answer;
  let { currentFee, currentTotal } = answer;

  // Read order contact/totals for notifications (and response when only fee changed)
  const { data: order, error: fetchErr } = await admin
    .from("orders")
    .select("id, customer_phone, status, delivery_fee_azn, total_azn")
    .eq("id", orderId)
    .single();

  if (fetchErr || !order) {
    res.status(404).json({ error: "not_found" });
    return;
  }

  if (currentFee === null) {
    currentFee =
      order.delivery_fee_azn !== null && order.delivery_fee_azn !== undefined
        ? Number(order.delivery_fee_azn)
        : null;
  }
  if (currentTotal === null) {
    currentTotal = Number(order.total_azn);
  }
  const effectiveOldStatus = oldStatus ?? order.status;

  // 3. Notifications (#615 Part A: customer receives only `shipped` with the final order).
  if (order.customer_phone && status === "shipped" && status !== effectiveOldStatus) {
    queueNotification({
      storeId: admin.storeId,
      type: "status_changed",
      recipient: order.customer_phone,
      payload: {
        order_id: orderId,
        status,
        old_status: effectiveOldStatus,
        delivery_fee: currentFee,
        total: currentTotal,
      },
    }).catch(() => {});
  }

  res.json({ success: true, delivery_fee: currentFee, total: currentTotal });
  return;
}
