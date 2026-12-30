import type { DbHandle } from "../lib/store-db";
import { orderNumbersById } from "../lib/order-number";

/** The age a hold must reach to be listed, when the caller names none. */
export const AGED_HOLD_DEFAULT_HOURS = 48;

export interface AgedOrderHoldItem {
  /** #715: the store's running order number, null when it could not be read. */
  order_number: number | null;
  id: string;
  status: string;
  source: string;
  customer_name: string;
  customer_phone: string;
  total_azn: number;
  created_at: string;
  oldest_hold_at: string;
  held_units: number;
  held_lines: number;
  age_hours: number;
  unanswered_calls: number;
  no_answer: boolean;
}

export interface AgedOrderHoldsResult {
  items: AgedOrderHoldItem[];
  total: number;
  hours: number;
}

/**
 * Read-time query for `pending` / `phone_verified` orders holding active `order_hold`
 * reservations older than `hours`, enriched with `order_marks` call flags (#440).
 */
export async function fetchAgedOrderHolds(
  admin: DbHandle,
  opts: { hours: number; limit: number; offset: number; countOnly?: boolean },
): Promise<{ ok: true; data: AgedOrderHoldsResult } | { ok: false; error: unknown; stage: string }> {
  const { hours, limit, offset, countOnly = false } = opts;
  const nowMs = Date.now();
  const thresholdIso = new Date(nowMs - hours * 3600 * 1000).toISOString();

  if (countOnly) {
    const { count, error } = await admin
      .from("order_aged_holds")
      .select("id", { count: "exact", head: true })
      .lte("oldest_hold_at", thresholdIso);
    if (error) return { ok: false, error, stage: "Failed to count aged order holds" };
    return { ok: true, data: { items: [], total: count ?? 0, hours } };
  }

  const { data: rows, count, error } = await admin
    .from("order_aged_holds")
    .select("*", { count: "exact" })
    .lte("oldest_hold_at", thresholdIso)
    .order("oldest_hold_at", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) return { ok: false, error, stage: "Failed to load aged order holds" };

  const list = rows ?? [];
  const ids = list.map((r) => r.id);
  const marksMap = new Map<string, { unanswered_calls: number; no_answer: boolean }>();
  if (ids.length > 0) {
    const { data: marks, error: marksErr } = await admin
      .from("order_marks")
      .select("order_id, unanswered_calls, no_answer")
      .in("order_id", ids);
    if (marksErr) return { ok: false, error: marksErr, stage: "Failed to load order marks for aged holds" };
    for (const m of marks ?? []) {
      marksMap.set(m.order_id, {
        unanswered_calls: Number(m.unanswered_calls ?? 0),
        no_answer: Boolean(m.no_answer),
      });
    }
  }

  // #715: the store's running number for each order; a failed read leaves the id's first characters on screen.
  const numbers = ids.length > 0 ? await orderNumbersById(admin, ids).catch(() => new Map<string, number>()) : new Map<string, number>();

  const items = list.map((row) => {
    const mark = marksMap.get(row.id);
    const holdMs = new Date(row.oldest_hold_at).getTime();
    return {
      id: row.id,
      order_number: numbers.get(row.id) ?? null,
      status: row.status,
      source: row.source,
      customer_name: row.customer_name,
      customer_phone: row.customer_phone,
      total_azn: Number(row.total_azn),
      created_at: row.created_at,
      oldest_hold_at: row.oldest_hold_at,
      held_units: Number(row.held_units),
      held_lines: Number(row.held_lines),
      age_hours: Number.isFinite(holdMs) ? Math.max(0, Math.floor((nowMs - holdMs) / 3600_000)) : 0,
      unanswered_calls: mark?.unanswered_calls ?? 0,
      no_answer: mark?.no_answer ?? false,
    };
  });

  return { ok: true, data: { items, total: count ?? 0, hours } };
}
