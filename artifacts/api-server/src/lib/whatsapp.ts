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

type StoreCtx = { name: string; phone: string; trackingBaseUrl: string };

async function storeContext(storeId: string): Promise<StoreCtx> {
  try {
    const admin = getAdminSupabase() as any;
    const [{ data }, { data: store }] = await Promise.all([
      admin.from("site_settings").select("store_name, contact").eq("store_id", storeId).maybeSingle(),
      admin.from("stores").select("slug, custom_domain").eq("id", storeId).maybeSingle(),
    ]);
    const n = data?.store_name ?? {};
    const domain = String(store?.custom_domain ?? "").trim();
    const slug = String(store?.slug ?? "").trim();
    const platform = (config.platformDomain ?? "").trim();
    const host = domain || (slug && platform ? `${slug}.${platform}` : "");
    return {
      name: String(n.az || n.en || n.ru || "").trim() || "Mağaza",
      phone: String(data?.contact?.phone ?? "").trim(),
      trackingBaseUrl: host ? `https://${host}` : "",
    };
  } catch {
    return { name: "Mağaza", phone: "", trackingBaseUrl: "" };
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

interface ShippedOrderSummary {
  items: Array<{ title: string; quantity: number }>;
  deliveryFee: number | null;
  totalAzn: number | null;
  paidByTransfer: boolean;
}

async function loadShippedOrderSummary(storeId: string, orderId: string): Promise<ShippedOrderSummary | null> {
  try {
    const admin = getAdminSupabase() as any;
    const [{ data: order }, { data: items }, { data: transfers }] = await Promise.all([
      admin.from("orders").select("delivery_fee_azn, total_azn").eq("store_id", storeId).eq("id", orderId).maybeSingle(),
      admin.from("order_items").select("product_title_snapshot, quantity").eq("order_id", orderId),
      admin.from("order_transfers").select("amount, voided_at").eq("order_id", orderId).is("voided_at", null),
    ]);
    if (!order) return null;
    const totalAzn = order.total_azn !== null && order.total_azn !== undefined ? Number(order.total_azn) : null;
    const transferred = (transfers ?? []).reduce((sum: number, t: any) => sum + Number(t.amount ?? 0), 0);
    return {
      items: (items ?? []).map((i: any) => ({
        title: String(i.product_title_snapshot ?? "Məhsul").trim() || "Məhsul",
        quantity: Number(i.quantity ?? 1),
      })),
      deliveryFee: order.delivery_fee_azn !== null && order.delivery_fee_azn !== undefined ? Number(order.delivery_fee_azn) : null,
      totalAzn,
      paidByTransfer: totalAzn !== null && totalAzn > 0 && transferred >= totalAzn - 0.005,
    };
  } catch {
    return null;
  }
}

/**
 * #615 Parts A & B: the only customer order message is `shipped`. It carries the final
 * items, delivery fee, total, payment method and a link to the customer's order page
 * (`/{locale}/orders/:shortId`, which still requires sign-in).
 */
export async function sendWhatsAppStatusUpdate(
  storeId: string, phone: string,
  orderId: string,
  status: string,
  deliveryFee?: number | null,
  totalAzn?: number,
): Promise<{ ok: boolean; error?: string }> {
  if (status !== "shipped") return { ok: true };
  const ctx = await storeContext(storeId);
  const shortId = orderId.slice(0, 8).toUpperCase();
  const summary = await loadShippedOrderSummary(storeId, orderId);

  const lines: string[] = [
    `🚚 ${ctx.name} — Sifariş #${shortId}`,
    "",
    "Sifarişiniz yola düşdü!",
  ];

  if (summary && summary.items.length > 0) {
    lines.push("", ...summary.items.map((i) => `• ${i.title} × ${i.quantity}`));
  }

  const finalFee = summary?.deliveryFee ?? (deliveryFee !== undefined ? deliveryFee : null);
  const finalTotal = summary?.totalAzn ?? (totalAzn !== undefined ? totalAzn : null);
  const paymentLabel = summary?.paidByTransfer ? "köçürmə ilə ödənilib" : "çatdırılmada nağd";

  if (finalFee !== null) {
    lines.push(Number(finalFee) > 0 ? `🚚 Çatdırılma: ${Number(finalFee).toFixed(2)} ₼` : "🚚 Çatdırılma: pulsuz");
  }
  if (finalTotal !== null) {
    lines.push(`💵 Yekun: ${Number(finalTotal).toFixed(2)} ₼ — ${paymentLabel}`);
  }
  if (ctx.trackingBaseUrl) {
    lines.push("", `Sifarişi izlə: ${ctx.trackingBaseUrl}/az/orders/${shortId}`);
  }
  const contact = contactLine(ctx, "Sualınız üçün: ");
  if (contact) lines.push(contact.trimStart());

  return sendMessage(storeId, phone, lines.join("\n"));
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
