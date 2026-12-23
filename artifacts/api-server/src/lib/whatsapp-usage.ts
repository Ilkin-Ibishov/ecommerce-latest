import type { StoreDb } from "./store-db";

/**
 * #615 Part E: how many WhatsApp messages a store sent this month and last month, by kind, from its `notifications`
 * rows. Months are shop months (Asia/Baku, UTC+4, no daylight saving). Each count is a head query, so a busy store is
 * not cut off at the API's row limit.
 */
const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;

export function bakuMonthStarts(now: Date): { thisMonth: string; lastMonth: string } {
  const baku = new Date(now.getTime() + BAKU_OFFSET_MS);
  const start = (year: number, month: number) => new Date(Date.UTC(year, month, 1) - BAKU_OFFSET_MS).toISOString();
  return {
    thisMonth: start(baku.getUTCFullYear(), baku.getUTCMonth()),
    lastMonth: start(baku.getUTCFullYear(), baku.getUTCMonth() - 1),
  };
}

/**
 * Kinds shown in Settings. `status_changed_old` holds the status messages sent before #615 (confirmed, delivered…),
 * so they are not counted as "on its way".
 */
const KINDS: Array<{ type: string; rowType: string; shipped?: boolean }> = [
  { type: "shipped", rowType: "status_changed", shipped: true },
  { type: "otp_code", rowType: "otp_code" },
  { type: "owner_delivery_failed", rowType: "owner_delivery_failed" },
  { type: "status_changed_old", rowType: "status_changed", shipped: false },
  { type: "order_confirmed", rowType: "order_confirmed" },
  { type: "delivery_fee_set", rowType: "delivery_fee_set" },
];

export interface UsageRow { type: string; this_month: number; last_month: number }

export async function whatsappUsage(
  db: StoreDb,
  storeId: string,
  now: Date,
): Promise<{ this_month_start: string; last_month_start: string; rows: UsageRow[] }> {
  const { thisMonth, lastMonth } = bakuMonthStarts(now);
  const count = async (kind: (typeof KINDS)[number], from: string, to: string | null): Promise<number> => {
    let q = db.from("notifications").select("id", { count: "exact", head: true })
      .eq("store_id", storeId).eq("channel", "whatsapp").eq("status", "sent").eq("type", kind.rowType)
      .gte("created_at", from);
    if (to) q = q.lt("created_at", to);
    if (kind.shipped === true) q = q.eq("payload->>status", "shipped");
    if (kind.shipped === false) q = q.neq("payload->>status", "shipped");
    const { count: n, error } = await q;
    if (error) throw error;
    return n ?? 0;
  };
  const rows = await Promise.all(KINDS.map(async (k) => ({
    type: k.type,
    this_month: await count(k, thisMonth, null),
    last_month: await count(k, lastMonth, thisMonth),
  })));
  return {
    this_month_start: thisMonth,
    last_month_start: lastMonth,
    rows: rows.filter((r) => r.this_month > 0 || r.last_month > 0),
  };
}
