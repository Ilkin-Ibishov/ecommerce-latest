import { getAdminSupabase } from "./supabase";
import { logger } from "./logger";
import { DEFAULT_STORE_ID } from "./request-store";
import {
  sendWhatsAppOwnerDeliveryFailed,
  sendWhatsAppStatusUpdate,
} from "./whatsapp";

export type NotifType =
  | "status_changed"
  | "owner_delivery_failed";

type NotifChannel = "whatsapp";

const ALLOWED_CUSTOMER_STATUSES = new Set(["shipped"]);

/**
 * Single allow-list (#615 Part A): only the `shipped` customer status update and
 * `owner_delivery_failed` (already gated by store setting) are sent via queueNotification.
 * Old `order_confirmed`, `delivery_fee_set`, and other status notifications are blocked
 * both on enqueue and on retry.
 */
export function isNotificationAllowed(
  type: string,
  payload?: Record<string, any> | null,
): boolean {
  if (type === "owner_delivery_failed") return true;
  if (type === "status_changed") {
    return typeof payload?.status === "string" && ALLOWED_CUSTOMER_STATUSES.has(payload.status);
  }
  return false;
}

async function sendNotificationByType(
  storeId: string,
  type: NotifType,
  recipient: string,
  payload: Record<string, any>,
): Promise<{ ok: boolean; error?: string }> {
  if (!isNotificationAllowed(type, payload)) {
    return { ok: false, error: "notification_disabled" };
  }
  if (type === "status_changed") {
    return sendWhatsAppStatusUpdate(
      storeId,
      recipient,
      payload.order_id,
      payload.status ?? "",
      payload.delivery_fee,
      payload.total !== undefined ? Number(payload.total) : undefined,
    );
  }
  if (type === "owner_delivery_failed") {
    return sendWhatsAppOwnerDeliveryFailed(storeId, recipient, payload.order_id, Number(payload.attempt_no ?? 1), String(payload.reason ?? ""));
  }
  return { ok: false, error: "unhandled type" };
}

/** The store a notification belongs to: its order's store, else the first store. */
async function storeOfOrder(admin: any, payload: Record<string, any> | null | undefined): Promise<string> {
  const orderId = payload?.order_id;
  if (typeof orderId === "string") {
    const { data } = await admin.from("orders").select("store_id").eq("id", orderId).maybeSingle();
    if (data?.store_id) return data.store_id as string;
  }
  return DEFAULT_STORE_ID;
}

export async function retryExistingNotification(
  admin: any,
  notif: {
    id: string;
    type: string;
    recipient: string;
    payload: Record<string, any>;
    attempts: number;
    store_id?: string;
  },
): Promise<{ ok: boolean; status: "sent" | "failed"; error?: string }> {
  if (!isNotificationAllowed(notif.type, notif.payload)) {
    return { ok: false, status: "failed", error: "notification_disabled" };
  }
  let result: { ok: boolean; error?: string } = { ok: false, error: "unhandled type" };
  try {
    result = await sendNotificationByType(notif.store_id ?? (await storeOfOrder(admin, notif.payload)), notif.type as NotifType, notif.recipient || "", notif.payload ?? {});
  } catch (err: any) {
    result = { ok: false, error: err?.message ?? "exception" };
  }

  if (result.ok) {
    await admin
      .from("notifications")
      .update({
        status: "sent",
        sent_at: new Date().toISOString(),
        error_message: null,
      })
      .eq("id", notif.id);
    return { ok: true, status: "sent" };
  }

  const errMsg = result.error ?? "unknown";
  await admin
    .from("notifications")
    .update({
      status: "failed",
      error_message: errMsg,
    })
    .eq("id", notif.id);
  return { ok: false, status: "failed", error: errMsg };
}

export async function queueNotification(params: {
  userId?: string;
  type: NotifType;
  channel?: NotifChannel;
  recipient?: string;
  payload: Record<string, any>;
  storeId?: string;
}): Promise<void> {
  const { userId, type, payload } = params;
  // #615 Part A: blocked customer notification types write no row and send nothing.
  if (!isNotificationAllowed(type, payload)) return;
  const channel = params.channel ?? "whatsapp";
  const recipient = params.recipient || "";
  const admin = getAdminSupabase();
  const storeId = params.storeId ?? (await storeOfOrder(admin, payload));

  let notifId: string | null = null;
  try {
    const { data } = await (admin as any)
      .from("notifications")
      .insert({
        store_id: storeId,
        user_id: userId ?? null,
        type,
        channel,
        recipient,
        payload,
        status: "pending",
        attempts: 0,
      })
      .select("id")
      .single();
    notifId = data?.id ?? null;
  } catch (err) {
    logger.warn({ err }, "Could not record notification row, sending anyway");
  }

  let result: { ok: boolean; error?: string } = { ok: false, error: "unhandled type" };

  try {
    if (type === "status_changed") {
      result = await sendNotificationByType(storeId, "status_changed", recipient, payload);
    } else if (type === "owner_delivery_failed") {
      result = await sendNotificationByType(storeId, "owner_delivery_failed", recipient, payload);
    }

    if (notifId) {
      if (result.ok) {
        await (admin as any)
          .from("notifications")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            attempts: 1,
            last_attempt_at: new Date().toISOString(),
          })
          .eq("id", notifId);
      } else {
        await (admin as any)
          .from("notifications")
          .update({
            status: "failed",
            attempts: 1,
            last_attempt_at: new Date().toISOString(),
            error_message: result.error ?? "unknown",
          })
          .eq("id", notifId);
      }
    }
  } catch (err: any) {
    if (notifId) {
      await (admin as any)
        .from("notifications")
        .update({
          status: "failed",
          attempts: 1,
          last_attempt_at: new Date().toISOString(),
          error_message: err?.message ?? "exception",
        })
        .eq("id", notifId);
    }
  }
}
