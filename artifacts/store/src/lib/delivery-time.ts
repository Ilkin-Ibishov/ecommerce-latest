import { useCallback, useEffect, useState } from "react";
import { bakuNow } from "@workspace/common";
import { apiJson } from "@/lib/api-client";
import { AZ_MONTHS, AZ_WEEKDAYS } from "@/lib/az-dates";

export { bakuNow };

// #506, #508 (docs/archive/design-notes/delivery-v2-phase-3.md): when the customer gets the order. Days are "YYYY-MM-DD" in
// Asia/Baku and come from the API; this file only formats them, so the device's clock and time zone change nothing.

/** The customer's answer: "" until they choose; `date` counts only with the choice "date", `slot_id` (#617) only with
 * a date whose day lists hours. */
export interface DeliveryTimeAnswer {
  choice: "" | "asap" | "date";
  date: string;
  slot_id?: string;
}

export const NO_DELIVERY_TIME: DeliveryTimeAnswer = { choice: "", date: "" };

/** The dates and optional agreed hours an order was saved with; empty on an order placed before #506. */
export interface OrderSchedule {
  promised_from?: string | null;
  promised_to?: string | null;
  delivery_time_choice?: string | null;
  delivery_slot_start?: string | null;
  delivery_slot_end?: string | null;
}

/** Editable agreed window form state (empty strings when unset). */
export interface DeliveryWindowInput {
  date: string;
  start: string;
  end: string;
}

export const EMPTY_DELIVERY_WINDOW: DeliveryWindowInput = { date: "", start: "", end: "" };

const clock = (v: string | null | undefined): string | null => (v ? v.slice(0, 5) : null);

/** Pre-fills the confirm form ONLY from a real customer day choice (never from an ASAP estimate). */
export function initialDeliveryWindow(order: OrderSchedule | null | undefined): DeliveryWindowInput {
  if (!order || order.delivery_time_choice !== "date" || !order.promised_from) {
    return { ...EMPTY_DELIVERY_WINDOW };
  }
  return {
    date: order.promised_from,
    start: clock(order.delivery_slot_start) ?? "",
    end: clock(order.delivery_slot_end) ?? "",
  };
}

/** True when two window form states hold the same day and hours. */
export function sameDeliveryWindow(a: DeliveryWindowInput, b: DeliveryWindowInput): boolean {
  return a.date === b.date && a.start === b.start && a.end === b.end;
}

/**
 * Single client-side validator for an agreed window (#614).
 * Returns "invalid" when date is empty/past (Asia/Baku), only one hour is filled, or end <= start.
 */
export function validateDeliveryWindow(win: DeliveryWindowInput, now: Date = new Date()): "invalid" | null {
  if (!win.date || win.date < bakuNow(now).day) return "invalid";
  const hasStart = win.start !== "";
  const hasEnd = win.end !== "";
  if (hasStart !== hasEnd) return "invalid";
  if (hasStart && win.end <= win.start) return "invalid";
  return null;
}

/** "14:00–18:00" when both hours are set, otherwise "". */
export function formatDeliveryHours(start: string | null | undefined, end: string | null | undefined): string {
  const s = clock(start);
  const e = clock(end);
  return s && e ? `${s}–${e}` : "";
}

const LATE_DONE_DELIVERY = new Set(["shipped", "delivered", "refused_at_delivery", "cancelled"]);
const LATE_DONE_PICKUP = new Set(["ready_for_dispatch", "shipped", "delivered", "refused_at_delivery", "cancelled"]);

/**
 * #614: true when an order's agreed window has started (in Asia/Baku) and the order has not yet left
 * (delivery: not shipped; pickup: not ready_for_dispatch). A day-only window is late once that day has passed.
 */
export function isOrderWindowLate(
  order: OrderSchedule & { status: string; is_pickup?: boolean | null },
  now: Date = new Date(),
): boolean {
  if (!order.promised_from || order.delivery_time_choice !== "date") return false;
  const done = order.is_pickup ? LATE_DONE_PICKUP : LATE_DONE_DELIVERY;
  if (done.has(order.status)) return false;
  const { day, time } = bakuNow(now);
  if (day > order.promised_from) return true;
  const start = clock(order.delivery_slot_start);
  return Boolean(start && day === order.promised_from && time >= start);
}

/** True when staff can still set or change the agreed window (delivery: before shipped; pickup: before delivered). */
export function canEditDeliveryWindow(order: { status: string; is_pickup?: boolean | null }): boolean {
  const closed = order.is_pickup
    ? new Set(["delivered", "refused_at_delivery", "cancelled"])
    : new Set(["shipped", "delivered", "refused_at_delivery", "cancelled"]);
  return !closed.has(order.status);
}

const DATE_LOCALE: Record<string, string> = { ru: "ru-RU", en: "en-GB" };
const utcDay = (day: string) => new Date(`${day}T00:00:00Z`);
const azDay = (d: Date) => `${d.getUTCDate()} ${AZ_MONTHS[d.getUTCMonth()]}`;
const format = (dateLocale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(dateLocale, { day: "numeric", month: "long", timeZone: "UTC", ...options });

/** "24 dekabr, cümə axşamı" */
export function formatDeliveryDay(day: string, locale: string): string {
  const date = utcDay(day);
  const dateLocale = DATE_LOCALE[locale];
  if (!dateLocale) return `${azDay(date)}, ${AZ_WEEKDAYS[date.getUTCDay()]}`;
  return format(dateLocale, { weekday: "long" }).format(date);
}

/** "23–24 dekabr", "31 dekabr – 2 yanvar", or one day; "" when nothing is promised. */
export function formatDeliveryWindow(from: string | null | undefined, to: string | null | undefined, locale: string): string {
  if (!from) return "";
  const [start, end] = [utcDay(from), utcDay(to ?? from)];
  const dateLocale = DATE_LOCALE[locale];
  if (dateLocale) return format(dateLocale, {}).formatRange(start, end);
  if (start.getTime() === end.getTime()) return azDay(start);
  return start.getUTCMonth() === end.getUTCMonth() ? `${start.getUTCDate()}–${azDay(end)}` : `${azDay(start)} – ${azDay(end)}`;
}

type Translate = (key: "DeliveryTime.asap") => string;

/** What an order page says after "When": the chosen day (+ hours when set), or "As soon as possible · 23–24 December". Null: nothing to say. */
export function orderTimeText(order: OrderSchedule, locale: string, t: Translate): string | null {
  if (order.delivery_time_choice === "date" && order.promised_from) {
    const day = formatDeliveryDay(order.promised_from, locale);
    const hours = formatDeliveryHours(order.delivery_slot_start, order.delivery_slot_end);
    return hours ? `${day} · ${hours}` : day;
  }
  const window = formatDeliveryWindow(order.promised_from, order.promised_to, locale);
  if (order.delivery_time_choice === "asap") return [t("DeliveryTime.asap"), window].filter(Boolean).join(" · ");
  return window || null;
}

export function deliveryTimeBody(
  time: DeliveryTimeAnswer,
): { choice: "asap" } | { choice: "date"; date: string; slot_id?: string } | undefined {
  if (time.choice === "asap") return { choice: "asap" };
  if (time.choice !== "date" || !time.date) return undefined;
  return time.slot_id ? { choice: "date", date: time.date, slot_id: time.slot_id } : { choice: "date", date: time.date };
}

/** #617: one of a day's hours. A full one is listed but cannot be chosen. */
export interface DeliverySlotOption {
  id: string;
  start: string;
  end: string;
  full: boolean;
}

/** #617: the hours of the chosen day; null when the day takes no hours (the store has none or has them off). */
export function slotsOfDay(days: DeliveryDays, day: string): DeliverySlotOption[] | null {
  return days.slots?.[day] ?? null;
}

/** #617: true when the answer still needs hours: its day lists some and none free is chosen. */
export function needsSlot(time: DeliveryTimeAnswer, days: DeliveryDays): boolean {
  if (time.choice !== "date" || !time.date) return false;
  const slots = slotsOfDay(days, time.date);
  return slots !== null && !slots.some((s) => s.id === time.slot_id && !s.full);
}

export interface DeliveryDays {
  /** null while loading and after a failure. */
  days: string[] | null;
  /** #617: each day's hours, by day; a day's null means it takes no hours. null while loading. */
  slots?: Record<string, DeliverySlotOption[] | null> | null;
  failed: boolean;
  reload: () => void;
}

/** The days a customer can choose for a method, up to 30 days ahead. */
export function useDeliveryDays(methodId: string): DeliveryDays {
  const [state, setState] = useState<Omit<DeliveryDays, "reload">>({ days: null, slots: null, failed: false });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ days: null, slots: null, failed: false });
    if (!methodId) return;
    apiJson<{ days: { date: string; slots?: DeliverySlotOption[] | null }[] }>(`/delivery-methods/${methodId}/days`)
      .then((r) => live && setState({
        days: r.days.map((d) => d.date),
        slots: Object.fromEntries(r.days.map((d) => [d.date, d.slots ?? null])),
        failed: false,
      }))
      .catch(() => live && setState({ days: null, slots: null, failed: true }));
    return () => { live = false; };
  }, [methodId, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { ...state, reload };
}
