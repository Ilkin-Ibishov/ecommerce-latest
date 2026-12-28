import { isProductionRuntime } from "./runtime-env";
/**
 * WhatsApp messaging via Evolution API v2 or UltraMsg (https://ultramsg.com).
 * Each store sends through its own instance (lib/messaging-credentials.ts); the platform
 * Evolution / UltraMsg env vars are the fallback. The store's name and
 * contact phone come from its own site_settings row.
 */
import { getAdminSupabase } from "./supabase";
import { platformCredentials, resolveCredentials, type Credentials } from "./messaging-credentials";
import { sendEvolutionText } from "./evolution-client";
import { config } from "./config";
import { logger } from "./logger";
import { buildShippedMessage, loadShippedOrder, type ShippedOrder } from "./shipped-message";
import { storePrimaryOrigin } from "./store-origins";
import { createStoreDb } from "./store-db";
import { loadOrderNumber } from "./order-number";
import { orderNo } from "@workspace/common";

type StoreCtx = { name: string; phone: string };

async function storeContext(storeId: string): Promise<StoreCtx> {
  try {
    const { data } = await (getAdminSupabase() as any)
      .from("site_settings").select("store_name, contact").eq("store_id", storeId).maybeSingle();
    const n = data?.store_name ?? {};
    return {
      name: String(n.az || n.en || n.ru || "").trim() || "Mağaza",
      phone: String(data?.contact?.phone ?? "").trim(),
    };
  } catch {
    return { name: "Mağaza", phone: "" };
  }
}

export async function sendWithCredentials(
  creds: Credentials | null,
  phone: string,
  message: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!creds) {
    if (isProductionRuntime()) {
      return { ok: false, error: "messaging_unavailable" };
    }
    logger.info({ provider: "mock" }, "WhatsApp mock send skipped");
    return { ok: true };
  }

  if (creds.provider === "evolution") {
    return sendEvolutionText(creds.instanceId, phone, message, creds.token);
  }

  try {
    // UltraMsg expects the phone in international format without leading +
    const to = phone.replace(/^\+/, "").replace(/\D/g, "");

    const response = await fetch(
      `https://api.ultramsg.com/${creds.instanceId}/messages/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: creds.token,
          to: `+${to}`,
          body: message,
        }),
        signal: AbortSignal.timeout(8_000),
      },
    );

    const data = await response.json() as any;

    if (!response.ok || data?.sent === "false" || data?.error) {
      const errMsg = data?.error ?? `HTTP ${response.status}`;
      logger.warn({ status: response.status, error: errMsg }, "WhatsApp send failed");
      return { ok: false, error: errMsg };
    }

    return { ok: true };
  } catch (err: any) {
    logger.error({ err }, "WhatsApp send error");
    return { ok: false, error: err?.message ?? "Unknown error" };
  }
}

async function sendMessage(storeId: string, phone: string, message: string): Promise<{ ok: boolean; error?: string }> {
  return sendWithCredentials(await resolveCredentials(storeId), phone, message);
}

/** Minimal monthly usage record for sign-in codes (#615 Part E): no message text, no code, no phone. */
async function recordOtpUsage(storeId: string, ok: boolean, error?: string): Promise<void> {
  try {
    const now = new Date().toISOString();
    await (getAdminSupabase() as any).from("notifications").insert({
      store_id: storeId,
      user_id: null,
      type: "otp_code",
      channel: "whatsapp",
      recipient: "",
      payload: {},
      status: ok ? "sent" : "failed",
      attempts: 1,
      last_attempt_at: now,
      ...(ok ? { sent_at: now } : { error_message: error ?? "send_failed" }),
    });
  } catch {
    // Usage counting must never block authentication.
  }
}

/** Sends a verification code. Passing storeId=null sends via the platform sender without reading any store's name or credentials. */
export async function sendWhatsAppOTP(storeId: string | null, phone: string, code: string): Promise<{ ok: boolean; error?: string }> {
  const senderName = storeId ? (await storeContext(storeId)).name : (config.platformDomain?.trim() || "Platform");
  const message =
    `${senderName}: Doğrulama kodunuz *${code}*. ` +
    `5 dəqiqə ərzində etibarlıdır. Heç kimlə paylaşmayın.`;
  if (!storeId) {
    return sendWithCredentials(platformCredentials(), phone, message);
  }
  const result = await sendMessage(storeId, phone, message);
  await recordOtpUsage(storeId, result.ok, result.error);
  return result;
}

/** Tells the account holder their password changed, so a reset they did not ask for is noticed. */
export async function sendWhatsAppPasswordChanged(storeId: string, phone: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await storeContext(storeId);
  const message =
    `${ctx.name}: Hesabınızın şifrəsi dəyişdirildi. Bunu siz etməmisinizsə, dərhal "Şifrəni unutdum" ilə yeni şifrə qoyun` +
    `${ctx.phone ? ` və mağaza ilə əlaqə saxlayın: ${ctx.phone}` : "."}`;
  return sendMessage(storeId, phone, message);
}

/** #536 (rbac-v1 §12.2 A2): tells a new seller or courier that the owner added them, and where to sign in. */
export async function sendWhatsAppStaffInvite(storeId: string, phone: string, adminUrl: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await storeContext(storeId);
  const message = `${ctx.name} sizi komandaya əlavə etdi. Giriş: ${adminUrl}`;
  return sendMessage(storeId, phone, message);
}

/**
 * #615 Parts A & B: the only customer order message is `shipped`. It carries the final items, delivery fee, total,
 * what is still due at the door and, for an order with an account, a link to the customer's order page
 * (`/{locale}/orders/:shortId`, which still requires sign-in). Which messages go at all is decided in
 * notifications.ts (`isNotificationAllowed`). deliveryFee and totalAzn are the caller's figures, used only when the
 * order cannot be read.
 */
export async function sendWhatsAppStatusUpdate(
  storeId: string, phone: string,
  orderId: string,
  status: string,
  deliveryFee?: number | null,
  totalAzn?: number,
): Promise<{ ok: boolean; error?: string }> {
  if (status !== "shipped") return { ok: false, error: "notification_disabled" };
  const [ctx, loaded, origin] = await Promise.all([
    storeContext(storeId),
    loadShippedOrder(getAdminSupabase(), storeId, orderId),
    storePrimaryOrigin(storeId).catch(() => null),
  ]);
  const order: ShippedOrder = loaded ?? {
    orderNumber: null,
    items: [],
    deliveryFee: deliveryFee ?? null,
    totalAzn: totalAzn ?? null,
    transferredAzn: 0,
    hasAccount: false,
  };
  const message = buildShippedMessage({ storeName: ctx.name, storePhone: ctx.phone, orderId, order, origin });
  return sendMessage(storeId, phone, message);
}

const ATTEMPT_REASONS_AZ: Record<string, string> = {
  not_home: "evdə yoxdur",
  no_answer: "telefona cavab vermir",
  wrong_address: "ünvan səhvdir və ya tapılmadı",
  customer_rescheduled: "müştəri başqa gün istədi",
  other: "digər",
};

/** #496 (FR-05): tells the owner that a delivery attempt failed, with its number and reason. */
export async function sendWhatsAppOwnerDeliveryFailed(
  storeId: string, phone: string, orderId: string, attemptNo: number, reason: string,
): Promise<{ ok: boolean; error?: string }> {
  const [ctx, orderNumber] = await Promise.all([
    storeContext(storeId),
    loadOrderNumber(createStoreDb(getAdminSupabase(), storeId), orderId).catch(() => null),
  ]);
  const message =
    `⚠️ ${ctx.name} — Sifariş #${orderNo({ id: orderId, order_number: orderNumber })}\n\n` +
    `Çatdırılmadı. Cəhd sayı: ${attemptNo}. Səbəb: ${ATTEMPT_REASONS_AZ[reason] ?? reason}.`;
  return sendMessage(storeId, phone, message);
}

export async function sendWhatsAppTestMessage(storeId: string, phone: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await storeContext(storeId);
  const message =
    `🔧 ${ctx.name} — WhatsApp test mesajı\n\n` +
    `Bu mesaj admin panelindən göndərildi. Əlaqə işləyir! ✅`;
  return sendMessage(storeId, phone, message);
}
