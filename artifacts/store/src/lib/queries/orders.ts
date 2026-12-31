import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@workspace/supabase-types";
import { buildOrderSearchOrFilter } from "@workspace/common";
import { orderDueFilter, type OrderDueFilter } from "@/lib/order-due";

// The orders list select string, reproduced exactly from the inline admin query
// so the returned column set is unchanged.
const ORDERS_SELECT =
  "id, order_number, status, total_azn, discount_azn, customer_name, customer_phone, delivery_address, delivery_fee_azn, created_at, city, delivery_method_name, is_pickup, delivery_time_choice, promised_from, promised_to, delivery_slot_start, delivery_slot_end";

/**
 * An order row as selected by the admin orders list — the subset of columns the
 * orders table renders.
 */
export type OrderRow = Pick<
  Tables<"orders">,
  | "id"
  | "order_number"
  | "status"
  | "total_azn"
  | "discount_azn"
  | "customer_name"
  | "customer_phone"
  | "delivery_address"
  | "city"
  | "delivery_method_name"
  | "is_pickup"
  | "delivery_time_choice"
  | "promised_from"
  | "promised_to"
  | "delivery_slot_start"
  | "delivery_slot_end"
  | "delivery_fee_azn"
  | "created_at"
>;

export interface GetOrdersArgs {
  offset?: number;
  limit?: number;
  search?: string;
  status?: string;
  from?: string;
  to?: string;
  /** #507: only the open orders due today, due tomorrow, or late (Asia/Baku). */
  due?: OrderDueFilter | "";
  /** The moment `due` is read at; defaults to now. */
  now?: Date;
}

// #909: one order search for the list and the CSV export, in @workspace/common; re-exported for the list tests.
export { buildOrderSearchOrFilter };

/**
 * Centralized order list query: selects list columns, orders by `created_at`
 * descending, applies `offset`/`limit` range paging, optional `status`,
 * optional `from`/`to` date bounds, PostgREST-safe name/phone/id search, and the #507 due lists.
 * Throws on Supabase error so callers can surface load failures.
 */
export async function getOrders(
  client: SupabaseClient<Database>,
  args: GetOrdersArgs = {},
): Promise<{ rows: OrderRow[]; count: number }> {
  const { offset = 0, limit = 30, search, status, from, to, due, now } = args;

  let query = client.from("orders").select(ORDERS_SELECT, { count: "exact" });

  if (status) {
    query = query.eq("status", status as Database["public"]["Enums"]["order_status"]);
  }
  if (from) {
    query = query.gte("created_at", from);
  }
  if (to) {
    query = query.lte("created_at", to);
  }
  if (search?.trim()) {
    query = query.or(buildOrderSearchOrFilter(search));
  }
  if (due) {
    for (const c of orderDueFilter(due, now)) {
      if (c.kind === "eq") query = query.eq(c.column, c.value);
      else if (c.kind === "notIn") query = query.not(c.column, "in", `(${c.values.join(",")})`);
      else query = query.or(c.filter);
    }
    // A due list reads in delivery order: the earliest day, then the earliest hours, then the newest order.
    query = query.order("promised_to", { ascending: true }).order("delivery_slot_start", { ascending: true, nullsFirst: false });
  }

  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    throw error;
  }

  return { rows: (data ?? []) as unknown as OrderRow[], count: count ?? 0 };
}
