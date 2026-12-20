import { getAdminSupabase } from "./supabase";
import { logger } from "./logger";
import { DEFAULT_STORE_ID } from "./request-store";
import {
  sendWhatsAppDeliveryFeeSet,
  sendWhatsAppOrderConfirmed,
  sendWhatsAppOwnerDeliveryFailed,
  sendWhatsAppStatusUpdate,
} from "./whatsapp";

type NotifType =
  | "order_confirmed"
  | "status_changed"
  | "delivery_fee_set"
  | "owner_delivery_failed";

type NotifChannel = "whatsapp";

async function sendNotificationByType(
  storeId: string,
  type: NotifType,
  recipient: string,
  payload: Record<string, any>,
): Promise<{ ok: boolean; error?: string }> {
  if (type === "order_confirmed") {
    return sendWhatsAppOrderConfirmed(
      storeId,
      recipient,
      payload.order_id,
      payload.item_count ?? 1,
      Number(payload.goods ?? payload.total ?? 0),
      payload.delivery_fee === null || payload.delivery_fee === undefined ? null : Number(payload.delivery_fee),
      Number(payload.total ?? 0),
    );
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
  if (type === "delivery_fee_set") {
    return sendWhatsAppDeliveryFeeSet(
      storeId,
      recipient,
      payload.order_id,
      Number(payload.delivery_fee ?? 0),
      Number(payload.total ?? 0),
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
    type: NotifType;
    recipient: string;
    payload: Record<string, any>;
    attempts: number;
    store_id?: string;
  },
): Promise<{ ok: boolean; status: "sent" | "failed"; error?: string }> {
  let result: { ok: boolean; error?: string } = { ok: false, error: "unhandled type" };
  try {
    result = await sendNotificationByType(notif.store_id ?? (await storeOfOrder(admin, notif.payload)), notif.type, notif.recipient || "", notif.payload ?? {});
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
    if (type === "order_confirmed") {
      result = await sendNotificationByType(storeId, "order_confirmed", recipient, payload);
    } else if (type === "status_changed") {
      result = await sendNotificationByType(storeId, "status_changed", recipient, payload);
    } else if (type === "delivery_fee_set") {
      result = await sendNotificationByType(storeId, "delivery_fee_set", recipient, payload);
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
