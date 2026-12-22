import { useCallback, useEffect, useState } from "react";
import { apiJson } from "@/lib/api-client";

// #506, #508 (docs/design-notes/delivery-v2-phase-3.md): when the customer gets the order. Days are "YYYY-MM-DD" in
// Asia/Baku and come from the API; this file only formats them, so the device's clock and time zone change nothing.

/** The customer's answer: "" until they choose; `date` counts only with the choice "date". */
export interface DeliveryTimeAnswer {
  choice: "" | "asap" | "date";
  date: string;
}

export const NO_DELIVERY_TIME: DeliveryTimeAnswer = { choice: "", date: "" };

/** The dates an order was saved with; empty on an order placed before #506. */
export interface OrderSchedule {
  promised_from?: string | null;
  promised_to?: string | null;
  delivery_time_choice?: string | null;
}

const DATE_LOCALE: Record<string, string> = { az: "az-AZ", ru: "ru-RU", en: "en-GB" };
const utcDay = (day: string) => new Date(`${day}T00:00:00Z`);
const format = (locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? DATE_LOCALE.az, { day: "numeric", month: "long", timeZone: "UTC", ...options });

/** "24 dekabr, cümə axşamı" */
export function formatDeliveryDay(day: string, locale: string): string {
  return format(locale, { weekday: "long" }).format(utcDay(day));
}

/** "23–24 dekabr", or one day; "" when nothing is promised. */
export function formatDeliveryWindow(from: string | null | undefined, to: string | null | undefined, locale: string): string {
  if (!from) return "";
  return format(locale, {}).formatRange(utcDay(from), utcDay(to ?? from));
}

type Translate = (key: "DeliveryTime.asap") => string;

/** What an order page says after "When": the chosen day, or "As soon as possible · 23–24 December". Null: nothing to say. */
export function orderTimeText(order: OrderSchedule, locale: string, t: Translate): string | null {
  if (order.delivery_time_choice === "date" && order.promised_from) return formatDeliveryDay(order.promised_from, locale);
  const window = formatDeliveryWindow(order.promised_from, order.promised_to, locale);
  if (order.delivery_time_choice === "asap") return [t("DeliveryTime.asap"), window].filter(Boolean).join(" · ");
  return window || null;
}

export function deliveryTimeBody(time: DeliveryTimeAnswer): { choice: "asap" } | { choice: "date"; date: string } | undefined {
  if (time.choice === "asap") return { choice: "asap" };
  return time.choice === "date" && time.date ? { choice: "date", date: time.date } : undefined;
}

export interface DeliveryDays {
  /** null while loading and after a failure. */
  days: string[] | null;
  failed: boolean;
  reload: () => void;
}

/** The days a customer can choose for a method, up to 30 days ahead. */
export function useDeliveryDays(methodId: string): DeliveryDays {
  const [state, setState] = useState<{ days: string[] | null; failed: boolean }>({ days: null, failed: false });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ days: null, failed: false });
    if (!methodId) return;
    apiJson<{ days: { date: string }[] }>(`/delivery-methods/${methodId}/days`)
      .then((r) => live && setState({ days: r.days.map((d) => d.date), failed: false }))
      .catch(() => live && setState({ days: null, failed: true }));
    return () => { live = false; };
  }, [methodId, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { ...state, reload };
}
