import { bakuTodayIso } from "@workspace/common";
import type { Json } from "@workspace/supabase-types";
import type { DbHandle } from "./store-db";

export { bakuTodayIso };

// #506, #508 (docs/archive/design-notes/delivery-v2-phase-3.md): the customer's answer to "when", and the promised dates as the
// API returns them. The database decides which days and hours are possible (OR020 to OR022).

export interface DeliveryTimeInput {
  choice: "asap" | "date";
  date?: string;
  slot_id?: string;
}

export interface DeliveryWindowInput {
  date: string;
  start?: string | null;
  end?: string | null;
}

export interface OrderSchedule {
  promised_from: string | null;
  promised_to: string | null;
  delivery_time_choice: string | null;
  /** "10:00", the hours the order was placed with. */
  delivery_slot_start: string | null;
  delivery_slot_end: string | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A YYYY-MM-DD that is on the calendar (not 31 February). */
export function isCalendarDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}

/** True when an agreed window has a real date >= today (Asia/Baku) and either no hours or a valid start < end pair. */
export function isDeliveryWindowOk(win: DeliveryWindowInput | null | undefined, now: Date = new Date()): boolean {
  if (!win) return true;
  if (!isCalendarDate(win.date) || win.date < bakuTodayIso(now)) return false;
  const hasStart = typeof win.start === "string" && win.start.length > 0;
  const hasEnd = typeof win.end === "string" && win.end.length > 0;
  if (hasStart !== hasEnd) return false;
  if (!hasStart) return true;
  if (!CLOCK.test(win.start!) || !CLOCK.test(win.end!)) return false;
  return win.end! > win.start!;
}

/** A chosen day must name a real day; "as soon as possible" needs nothing more. Whether an answer is needed at all is
 * `lacksDeliveryTime`'s question. */
export function isDeliveryTimeOk(time: DeliveryTimeInput | null | undefined): boolean {
  return !time || time.choice === "asap" || (time.date !== undefined && isCalendarDate(time.date));
}

/** The answer the routes give an order that should have said when. */
export const DELIVERY_TIME_REQUIRED = { error: "delivery_time_required" } as const;

/**
 * #508 step 6: on a store with delivery methods (the quote then carries a method) every order says when, online, by
 * phone or on WhatsApp. A store without methods is asked for no time.
 */
export function lacksDeliveryTime(delivery: unknown, time: DeliveryTimeInput | null | undefined): boolean {
  return Boolean(delivery) && !time;
}

/** The p_schedule argument of the placement functions, or undefined when the caller sent no answer. */
export function scheduleArg(time: DeliveryTimeInput | null | undefined): Json | undefined {
  if (!time) return undefined;
  if (time.choice === "asap") return { choice: "asap" };
  return { choice: "date", date: time.date ?? null, ...(time.slot_id ? { slot_id: time.slot_id } : {}) };
}

/** The p_window argument for atomic manual order placement, or undefined when omitted. */
export function windowArg(win: DeliveryWindowInput | null | undefined): Json | undefined {
  if (!win) return undefined;
  return { date: win.date, start: win.start ?? null, end: win.end ?? null };
}

/** Single API helper for calling set_order_delivery_window. */
export async function setDeliveryWindow(
  db: DbHandle,
  orderId: string,
  actorId: string,
  win: DeliveryWindowInput,
) {
  return db.rpc("set_order_delivery_window", {
    p_order: orderId,
    p_actor: actorId,
    p_day: win.date,
    p_start: win.start ?? undefined,
    p_end: win.end ?? undefined,
  });
}

/** Atomically confirms a pending order (pending -> phone_verified) and saves its agreed window. */
export async function confirmOrderWithWindow(
  db: DbHandle,
  orderId: string,
  actorId: string,
  win: DeliveryWindowInput,
  fee?: number,
) {
  const { data, error } = await db.rpc("confirm_order_with_window", {
    p_order: orderId,
    p_actor: actorId,
    p_day: win.date,
    p_start: win.start ?? undefined,
    p_end: win.end ?? undefined,
    p_fee: fee,
  });
  const row = Array.isArray(data) ? data[0] : data;
  return { data: row ?? null, error };
}

const clock = (v: string | null | undefined): string | null => (v ? v.slice(0, 5) : null);

/** The order's dates and hours from its row. */
export function scheduleOf(row: Partial<OrderSchedule> | null | undefined): OrderSchedule {
  return {
    promised_from: row?.promised_from ?? null,
    promised_to: row?.promised_to ?? null,
    delivery_time_choice: row?.delivery_time_choice ?? null,
    delivery_slot_start: clock(row?.delivery_slot_start),
    delivery_slot_end: clock(row?.delivery_slot_end),
  };
}

/** What a placed order was saved with. The order exists already, so a failed read answers empty fields, not an error. */
export async function loadOrderSchedule(db: DbHandle, orderId: string): Promise<OrderSchedule> {
  const { data } = await db
    .from("orders")
    .select("promised_from, promised_to, delivery_time_choice, delivery_slot_start, delivery_slot_end")
    .eq("id", orderId)
    .maybeSingle();
  return scheduleOf(data);
}
