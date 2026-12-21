import { isProductionRuntime } from "./runtime-env";
/**
 * WhatsApp messaging via UltraMsg (https://ultramsg.com).
 * Each store sends through its own instance (lib/messaging-credentials.ts); the platform
 * ULTRAMSG_INSTANCE / ULTRAMSG_TOKEN env vars are the fallback. The store's name and
 * contact phone come from its own site_settings row.
 */
import { getAdminSupabase } from "./supabase";
import { platformCredentials, resolveCredentials, type Credentials } from "./messaging-credentials";
import { config } from "./config";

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

const contactLine = (ctx: StoreCtx, lead: string): string => (ctx.phone ? `\n${lead}${ctx.phone}` : "");

async function sendWithCredentials(creds: Credentials | null, phone: string, message: string): Promise<{ ok: boolean; error?: string }> {
  if (!creds) {
    if (isProductionRuntime()) {
      return { ok: false, error: "messaging_unavailable" };
    }
    console.log(`[WhatsApp MOCK] To ${phone}:\n${message}`);
    return { ok: true };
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
      },
    );

    const data = await response.json() as any;

    if (!response.ok || data?.sent === "false" || data?.error) {
      const errMsg = data?.error ?? `HTTP ${response.status}`;
      console.error(`[WhatsApp] Send failed: ${errMsg}`);
      return { ok: false, error: errMsg };
    }

    return { ok: true };
  } catch (err: any) {
    console.error("[WhatsApp] Error:", err);
    return { ok: false, error: err?.message ?? "Unknown error" };
  }
}

async function sendMessage(storeId: string, phone: string, message: string): Promise<{ ok: boolean; error?: string }> {
  return sendWithCredentials(await resolveCredentials(storeId), phone, message);
}

/** Sends a verification code. Passing storeId=null sends via the platform sender without reading any store's name or credentials. */
export async function sendWhatsAppOTP(storeId: string | null, phone: string, code: string): Promise<{ ok: boolean; error?: string }> {
  const senderName = storeId ? (await storeContext(storeId)).name : (config.platformDomain?.trim() || "Platform");
  const message =
    `${senderName}: Doğrulama kodunuz *${code}*. ` +
    `5 dəqiqə ərzində etibarlıdır. Heç kimlə paylaşmayın.`;
  return storeId
    ? sendMessage(storeId, phone, message)
    : sendWithCredentials(platformCredentials(), phone, message);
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

/** Delivery-fee and grand-total lines shared by every message that states a known fee. */
function feeAndTotalLines(deliveryFee: number, totalAzn: number): { feeLine: string; totalLine: string } {
  const feeLine = Number(deliveryFee) > 0
    ? `🚚 Çatdırılma: ${Number(deliveryFee).toFixed(2)} ₼`
    : `🚚 Çatdırılma: pulsuz`;
  const totalLine = `💵 Yekun: ${Number(totalAzn).toFixed(2)} ₼ — çatdırılmada nağd`;
  return { feeLine, totalLine };
}

export async function sendWhatsAppOrderConfirmed(
  storeId: string, phone: string,
  orderId: string,
  itemCount: number,
  goodsAzn: number,
  deliveryFee: number | null,
  totalAzn: number,
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await storeContext(storeId);
  const shortId = orderId.slice(0, 8).toUpperCase();
  let tail = `🚚 Çatdırılma: təsdiq zamanı bildirilir\n💵 Ödəniş: Çatdırılmada nağd`;
  if (deliveryFee !== null) {
    const { feeLine, totalLine } = feeAndTotalLines(deliveryFee, totalAzn);
    tail = `${feeLine}\n${totalLine}`;
  }
  const message =
    `✅ ${ctx.name}\n\n` +
    `Sifariş #${shortId} qəbul edildi!\n` +
    `📦 ${itemCount} məhsul · ${goodsAzn.toFixed(2)} ₼\n` +
    `${tail}\n`+contactLine(ctx, "Sualınız üçün: ");
  return sendMessage(storeId, phone, message);
}

export async function sendWhatsAppStatusUpdate(
  storeId: string, phone: string,
  orderId: string,
  status: string,
  deliveryFee?: number | null,
  totalAzn?: number,
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await storeContext(storeId);
  const shortId = orderId.slice(0, 8).toUpperCase();

  let phoneVerifiedMsg =
    `📋 ${ctx.name} — Sifariş #${shortId}\n\n` +
    `Sifarişiniz təsdiqləndi və hazırlanmağa başlandı.`;

  if (deliveryFee !== null && deliveryFee !== undefined) {
    const { feeLine, totalLine } = feeAndTotalLines(deliveryFee, totalAzn ?? 0);
    phoneVerifiedMsg += `\n${feeLine}${totalAzn !== undefined ? `\n${totalLine}` : ""}`;
  }

  const statusMessages: Record<string, string> = {
    phone_verified: phoneVerifiedMsg,
    ready_for_dispatch:
      `📦 ${ctx.name} — Sifariş #${shortId}\n\n` +
      `Sifarişiniz hazırdır.`,
    shipped:
      `🚚 ${ctx.name} — Sifariş #${shortId}\n\n` +
      `Sifarişiniz yola düşdü! Kuryerimiz sizə çatdıracaq.`,
    delivered:
      `🎉 ${ctx.name} — Sifariş #${shortId}\n\n` +
      `Sifarişiniz çatdırıldı. ${ctx.name}-i seçdiyiniz üçün təşəkkür edirik!`,
    refused_at_delivery:
      `↩️ ${ctx.name} — Sifariş #${shortId}\n\n` +
      `Sifarişiniz qəbul edilmədi və geri qaytarıldı.` +
      contactLine(ctx, "Ətraflı məlumat üçün: "),
    cancelled:
      `❌ ${ctx.name} — Sifariş #${shortId}\n\n` +
      `Sifarişiniz ləğv edildi.` +
      contactLine(ctx, "Sualınız varsa: "),
  };

  const message = statusMessages[status];
  if (!message) return { ok: true };
  return sendMessage(storeId, phone, message);
}

export async function sendWhatsAppDeliveryFeeSet(
  storeId: string, phone: string,
  orderId: string,
  deliveryFee: number,
  totalAzn: number,
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await storeContext(storeId);
  const shortId = orderId.slice(0, 8).toUpperCase();
  const { feeLine, totalLine } = feeAndTotalLines(deliveryFee, totalAzn);
  const message =
    `📋 ${ctx.name} — Sifariş #${shortId}\n\n` +
    `${feeLine}\n` +
    `${totalLine}\n`+contactLine(ctx, "Sualınız üçün: ");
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
  const ctx = await storeContext(storeId);
  const shortId = orderId.slice(0, 8).toUpperCase();
  const message =
    `⚠️ ${ctx.name} — Sifariş #${shortId}\n\n` +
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
