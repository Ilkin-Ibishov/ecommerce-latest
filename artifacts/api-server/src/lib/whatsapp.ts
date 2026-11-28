/**
 * WhatsApp messaging via UltraMsg (https://ultramsg.com)
 * Free tier: 1,000 messages/day · no server required · 5-min setup
 *
 * Required env vars:
 *   ULTRAMSG_INSTANCE  — Instance ID shown on the UltraMsg dashboard (e.g. "instance123456")
 *   ULTRAMSG_TOKEN     — API token shown on the UltraMsg dashboard
 */

const ULTRAMSG_INSTANCE = process.env.ULTRAMSG_INSTANCE ?? "";
const ULTRAMSG_TOKEN = process.env.ULTRAMSG_TOKEN ?? "";
const STORE_NAME = process.env.VITE_STORE_NAME ?? "ILK Electronics";
const ADMIN_PHONE = process.env.ADMIN_PHONE ?? "+994556195907";

async function sendMessage(phone: string, message: string): Promise<{ ok: boolean; error?: string }> {
  if (!ULTRAMSG_INSTANCE || !ULTRAMSG_TOKEN) {
    console.log(`[WhatsApp MOCK] To ${phone}:\n${message}`);
    return { ok: true };
  }

  try {
    // UltraMsg expects the phone in international format without leading +
    const to = phone.replace(/^\+/, "").replace(/\D/g, "");

    const response = await fetch(
      `https://api.ultramsg.com/${ULTRAMSG_INSTANCE}/messages/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: ULTRAMSG_TOKEN,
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

export async function sendWhatsAppOTP(phone: string, code: string): Promise<void> {
  const message =
    `${STORE_NAME}: Doğrulama kodunuz *${code}*. ` +
    `10 dəqiqə ərzində etibarlıdır. Heç kimlə paylaşmayın.`;
  await sendMessage(phone, message);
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
  phone: string,
  orderId: string,
  itemCount: number,
  goodsAzn: number,
  deliveryFee: number | null,
  totalAzn: number,
): Promise<{ ok: boolean; error?: string }> {
  const shortId = orderId.slice(0, 8).toUpperCase();
  let tail = `🚚 Çatdırılma: təsdiq zamanı bildirilir\n💵 Ödəniş: Çatdırılmada nağd`;
  if (deliveryFee !== null) {
    const { feeLine, totalLine } = feeAndTotalLines(deliveryFee, totalAzn);
    tail = `${feeLine}\n${totalLine}`;
  }
  const message =
    `✅ ${STORE_NAME}\n\n` +
    `Sifariş #${shortId} qəbul edildi!\n` +
    `📦 ${itemCount} məhsul · ${goodsAzn.toFixed(2)} ₼\n` +
    `${tail}\n\n` +
    `Sualınız üçün: ${ADMIN_PHONE}`;
  return sendMessage(phone, message);
}

export async function sendWhatsAppStatusUpdate(
  phone: string,
  orderId: string,
  status: string,
  deliveryFee?: number | null,
  totalAzn?: number,
): Promise<{ ok: boolean; error?: string }> {
  const shortId = orderId.slice(0, 8).toUpperCase();

  let phoneVerifiedMsg =
    `📋 ${STORE_NAME} — Sifariş #${shortId}\n\n` +
    `Sifarişiniz təsdiqləndi və hazırlanmağa başlandı.`;

  if (deliveryFee !== null && deliveryFee !== undefined) {
    const { feeLine, totalLine } = feeAndTotalLines(deliveryFee, totalAzn ?? 0);
    phoneVerifiedMsg += `\n${feeLine}${totalAzn !== undefined ? `\n${totalLine}` : ""}`;
  }

  const statusMessages: Record<string, string> = {
    phone_verified: phoneVerifiedMsg,
    courier_assigned:
      `🚴 ${STORE_NAME} — Sifariş #${shortId}\n\n` +
      `Kuryerimiz sifarişinizi götürdü. Tezliklə çatdırılacaq!`,
    shipped:
      `🚚 ${STORE_NAME} — Sifariş #${shortId}\n\n` +
      `Sifarişiniz yola düşdü! Kuryerimiz sizə çatdıracaq.`,
    delivered:
      `🎉 ${STORE_NAME} — Sifariş #${shortId}\n\n` +
      `Sifarişiniz çatdırıldı. ${STORE_NAME}-i seçdiyiniz üçün təşəkkür edirik!`,
    refused_at_delivery:
      `↩️ ${STORE_NAME} — Sifariş #${shortId}\n\n` +
      `Sifarişiniz qəbul edilmədi və geri qaytarıldı.\n` +
      `Ətraflı məlumat üçün: ${ADMIN_PHONE}`,
    cancelled:
      `❌ ${STORE_NAME} — Sifariş #${shortId}\n\n` +
      `Sifarişiniz ləğv edildi.\n` +
      `Sualınız varsa: ${ADMIN_PHONE}`,
  };

  const message = statusMessages[status];
  if (!message) return { ok: true };
  return sendMessage(phone, message);
}

export async function sendWhatsAppDeliveryFeeSet(
  phone: string,
  orderId: string,
  deliveryFee: number,
  totalAzn: number,
): Promise<{ ok: boolean; error?: string }> {
  const shortId = orderId.slice(0, 8).toUpperCase();
  const { feeLine, totalLine } = feeAndTotalLines(deliveryFee, totalAzn);
  const message =
    `📋 ${STORE_NAME} — Sifariş #${shortId}\n\n` +
    `${feeLine}\n` +
    `${totalLine}\n\n` +
    `Sualınız üçün: ${ADMIN_PHONE}`;
  return sendMessage(phone, message);
}

export async function sendWhatsAppTestMessage(phone: string): Promise<{ ok: boolean; error?: string }> {
  const message =
    `🔧 ${STORE_NAME} — WhatsApp test mesajı\n\n` +
    `Bu mesaj admin panelindən göndərildi. Əlaqə işləyir! ✅`;
  return sendMessage(phone, message);
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(ULTRAMSG_INSTANCE && ULTRAMSG_TOKEN);
}

export function getWhatsAppInstance(): string {
  return ULTRAMSG_INSTANCE || "(not configured)";
}
