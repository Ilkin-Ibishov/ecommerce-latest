import { orderNo } from "@workspace/common";
import type { DbHandle } from "./store-db";

/**
 * #615 Parts A & B: the one customer order message, sent when the order goes on the way. Loading the order and
 * writing the text are split so the text can be tested without a database.
 */
export interface ShippedOrder {
  /** #715: the store's running number for the order ("1001"); null when it cannot be read. */
  orderNumber: number | null;
  items: Array<{ title: string; quantity: number }>;
  deliveryFee: number | null;
  totalAzn: number | null;
  /** Sum of the order's transfers that are not voided. */
  transferredAzn: number;
  /** The order belongs to a customer account, so its tracking page opens once they sign in. */
  hasAccount: boolean;
}

export interface ShippedMessageInput {
  storeName: string;
  storePhone: string;
  orderId: string;
  order: ShippedOrder;
  /** The store's primary origin (`https://host`), or null when it has none. */
  origin: string | null;
}

const azn = (n: number): string => `${n.toFixed(2)} ₼`;

/** What the customer still pays at the door, after transfers already made. */
export function paymentLine(totalAzn: number, transferredAzn: number): string {
  const due = Math.round((totalAzn - transferredAzn) * 100) / 100;
  if (totalAzn > 0 && due <= 0) return `💵 Yekun: ${azn(totalAzn)} — köçürmə ilə ödənilib`;
  if (transferredAzn > 0) {
    return `💵 Yekun: ${azn(totalAzn)} — ödənilib: ${azn(transferredAzn)}, çatdırılmada ödəniləcək: ${azn(due)}`;
  }
  return `💵 Yekun: ${azn(totalAzn)} — çatdırılmada ödəniləcək`;
}

export function buildShippedMessage({ storeName, storePhone, orderId, order, origin }: ShippedMessageInput): string {
  // #715: the message names the order by its number; the link keeps the id, so links already sent keep working.
  const shortId = orderId.slice(0, 8);
  const label = orderNo({ id: orderId, order_number: order.orderNumber });
  const lines: string[] = [`🚚 ${storeName} — Sifariş #${label}`, "", "Sifarişiniz yola düşdü!"];
  if (order.items.length > 0) lines.push("", ...order.items.map((i) => `• ${i.title} × ${i.quantity}`));
  if (order.deliveryFee !== null) {
    lines.push(order.deliveryFee > 0 ? `🚚 Çatdırılma: ${azn(order.deliveryFee)}` : "🚚 Çatdırılma: pulsuz");
  }
  if (order.totalAzn !== null) lines.push(paymentLine(order.totalAzn, order.transferredAzn));
  // The page needs sign-in and opens only an order of the signed-in account; an order without one would show "not found".
  if (origin && order.hasAccount) lines.push("", `Sifarişi izlə: ${origin}/az/orders/${shortId}`);
  if (storePhone) lines.push(`Sualınız üçün: ${storePhone}`);
  return lines.join("\n");
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** The final order as it leaves: items, fee, total and transfers, all scoped to the store. Null when it cannot be read. */
export async function loadShippedOrder(admin: DbHandle, storeId: string, orderId: string): Promise<ShippedOrder | null> {
  try {
    const [orderRes, itemsRes, transfersRes] = await Promise.all([
      admin.from("orders").select("order_number, delivery_fee_azn, total_azn, user_id").eq("store_id", storeId).eq("id", orderId).maybeSingle(),
      admin.from("order_items").select("product_title_snapshot, quantity").eq("store_id", storeId).eq("order_id", orderId),
      admin.from("order_transfers").select("amount").eq("store_id", storeId).eq("order_id", orderId).is("voided_at", null),
    ]);
    const order = orderRes.data;
    if (orderRes.error || !order) return null;
    return {
      orderNumber: order.order_number ?? null,
      items: (itemsRes.data ?? []).map((i) => ({
        title: String(i.product_title_snapshot ?? "").trim() || "Məhsul",
        quantity: Number(i.quantity ?? 1),
      })),
      deliveryFee: num(order.delivery_fee_azn),
      totalAzn: num(order.total_azn),
      transferredAzn: (transfersRes.data ?? []).reduce((sum, t) => sum + Number(t.amount ?? 0), 0),
      hasAccount: order.user_id !== null,
    };
  } catch {
    return null;
  }
}
