import { addCalendarDays, bakuNow } from "@workspace/common";
import { clock, type OrderSchedule } from "@/lib/delivery-time";

// #507: which open orders are due today, tomorrow, or late. An order is due on its `promised_to` day (Asia/Baku): the
// chosen or agreed day (`promised_from = promised_to`), or the last day of an "as soon as possible" estimate. The late
// rule is one rule, read by the badge (`isOrderLate`) and by the list filter (`orderDueFilter`), so they never disagree.

export const ORDER_DUE_FILTERS = ["today", "tomorrow", "late"] as const;
export type OrderDueFilter = (typeof ORDER_DUE_FILTERS)[number];

export function parseOrderDueFilter(value: string | null | undefined): OrderDueFilter | "" {
  return (ORDER_DUE_FILTERS as readonly string[]).includes(value ?? "") ? (value as OrderDueFilter) : "";
}

/** Closed orders are never due. */
const FINISHED = ["delivered", "refused_at_delivery", "cancelled"] as const;
/** #614: an order is no longer late once it has left: a delivery when shipped, a pickup when ready to collect. */
const LEFT_DELIVERY = ["shipped", ...FINISHED] as const;
const LEFT_PICKUP = ["ready_for_dispatch", ...LEFT_DELIVERY] as const;

/**
 * True when an order has not left and its promise has run out (Asia/Baku): its `promised_to` day has passed (#507), or
 * it is the chosen day and the agreed hours have started (#614).
 */
export function isOrderLate(
  order: OrderSchedule & { status: string; is_pickup?: boolean | null },
  now: Date = new Date(),
): boolean {
  if (!order.promised_to) return false;
  const left: readonly string[] = order.is_pickup ? LEFT_PICKUP : LEFT_DELIVERY;
  if (left.includes(order.status)) return false;
  const { day, time } = bakuNow(now);
  if (day > order.promised_to) return true;
  const start = clock(order.delivery_slot_start);
  return Boolean(order.delivery_time_choice === "date" && start && day === order.promised_to && time >= start);
}

/** PostgREST conditions for one list; each entry is one `and(...)`/column condition, all combined with AND. */
export type OrderDueCondition =
  | { kind: "eq"; column: "promised_to"; value: string }
  | { kind: "notIn"; column: "status"; values: readonly string[] }
  | { kind: "or"; filter: string };

const list = (values: readonly string[]) => `(${values.join(",")})`;

/** The same rule as `isOrderLate`, as one PostgREST `or` filter over the orders table. */
function lateOrFilter(day: string, time: string): string {
  const passed = [`promised_to.lt.${day}`];
  const started = ["delivery_time_choice.eq.date", `promised_to.eq.${day}`, `delivery_slot_start.lte."${time}"`];
  const kinds = [
    ["false", LEFT_DELIVERY],
    ["true", LEFT_PICKUP],
  ] as const;
  return kinds
    .flatMap(([pickup, left]) =>
      [passed, started].map((when) => `and(is_pickup.is.${pickup},status.not.in.${list(left)},${when.join(",")})`),
    )
    .join(",");
}

/** The conditions that keep only the orders of one due list, read at `now` in Asia/Baku. */
export function orderDueFilter(due: OrderDueFilter, now: Date = new Date()): OrderDueCondition[] {
  const { day, time } = bakuNow(now);
  if (due === "late") return [{ kind: "or", filter: lateOrFilter(day, time) }];
  return [
    { kind: "eq", column: "promised_to", value: due === "today" ? day : addCalendarDays(day, 1) },
    { kind: "notIn", column: "status", values: FINISHED },
  ];
}
