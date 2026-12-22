import type { Json } from "@workspace/supabase-types";
import type { DbHandle } from "./store-db";

// #506, #508 (docs/design-notes/delivery-v2-phase-3.md): the customer's answer to "when", and the promised dates as the
// API returns them. The database decides which days and hours are possible (OR020 to OR022).

export interface DeliveryTimeInput {
  choice: "asap" | "date";
  date?: string;
  slot_id?: string;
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

/** A YYYY-MM-DD that is on the calendar (not 31 February). */
export function isCalendarDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}

/** A chosen day must name a real day; "as soon as possible" needs nothing more. No answer at all is allowed for now. */
export function isDeliveryTimeOk(time: DeliveryTimeInput | null | undefined): boolean {
  return !time || time.choice === "asap" || (time.date !== undefined && isCalendarDate(time.date));
}

/** The p_schedule argument of the placement functions, or undefined when the caller sent no answer. */
export function scheduleArg(time: DeliveryTimeInput | null | undefined): Json | undefined {
  if (!time) return undefined;
  if (time.choice === "asap") return { choice: "asap" };
  return { choice: "date", date: time.date ?? null, ...(time.slot_id ? { slot_id: time.slot_id } : {}) };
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
