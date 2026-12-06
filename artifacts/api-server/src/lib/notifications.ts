import { getAdminSupabase } from "./supabase";
import {
  sendWhatsAppDeliveryFeeSet,
  sendWhatsAppOrderConfirmed,
  sendWhatsAppStatusUpdate,
} from "./whatsapp";

type NotifType =
  | "order_confirmed"
  | "status_changed"
  | "delivery_fee_set";

type NotifChannel = "whatsapp";

async function sendNotificationByType(
  type: NotifType,
  recipient: string,
  payload: Record<string, any>,
): Promise<{ ok: boolean; error?: string }> {
  if (type === "order_confirmed") {
    return sendWhatsAppOrderConfirmed(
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
      recipient,
      payload.order_id,
      payload.status ?? "",
      payload.delivery_fee,
      payload.total !== undefined ? Number(payload.total) : undefined,
    );
  }
  if (type === "delivery_fee_set") {
    return sendWhatsAppDeliveryFeeSet(
      recipient,
      payload.order_id,
      Number(payload.delivery_fee ?? 0),
      Number(payload.total ?? 0),
    );
  }
  return { ok: false, error: "unhandled type" };
}

export async function retryExistingNotification(
  admin: any,
  notif: {
    id: string;
    type: NotifType;
    recipient: string;
    payload: Record<string, any>;
    attempts: number;
  },
): Promise<{ ok: boolean; status: "sent" | "failed"; error?: string }> {
  let result: { ok: boolean; error?: string } = { ok: false, error: "unhandled type" };
  try {
    result = await sendNotificationByType(notif.type, notif.recipient || "", notif.payload ?? {});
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
}): Promise<void> {
  const { userId, type, payload } = params;
  const channel = params.channel ?? "whatsapp";
  const recipient = params.recipient || "";
  const admin = getAdminSupabase();

  let notifId: string | null = null;
  try {
    const { data } = await (admin as any)
      .from("notifications")
      .insert({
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
  } catch {
  }

  let result: { ok: boolean; error?: string } = { ok: false, error: "unhandled type" };

  try {
    if (type === "order_confirmed") {
      result = await sendNotificationByType("order_confirmed", recipient, payload);
    } else if (type === "status_changed") {
      result = await sendNotificationByType("status_changed", recipient, payload);
    } else if (type === "delivery_fee_set") {
      result = await sendNotificationByType("delivery_fee_set", recipient, payload);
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
