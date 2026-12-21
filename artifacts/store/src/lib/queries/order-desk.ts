import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@workspace/supabase-types";

type MarksView = Database["public"]["Views"]["order_marks"]["Row"];

// S9 reads for the order desk: the calls and transfers of one order and the marks of a page of orders.
// Writes go through the API (/admin/orders/:id/calls, /transfers); RLS lets owner and seller read these.

export type OrderCallRow = Pick<Tables<"order_calls">, "id" | "outcome" | "note" | "created_at" | "called_by">;
export type OrderTransferRow = Pick<
  Tables<"order_transfers">,
  "id" | "amount" | "note" | "created_at" | "recorded_by" | "voided_at" | "void_reason"
>;
export type OrderMarkRow = Pick<
  MarksView,
  | "order_id" | "source" | "unanswered_calls" | "no_answer" | "paid_by_transfer" | "to_collect" | "overpaid" | "reconfirm"
  | "reconfirm_total" | "short_units"
>;

// short_units (#441): the order's units that on hand no longer covers when the oldest order gets its units first.
const MARK_COLUMNS =
  "order_id, source, unanswered_calls, no_answer, paid_by_transfer, to_collect, overpaid, reconfirm, reconfirm_total, short_units";

export async function getOrderCalls(client: SupabaseClient<Database>, orderId: string): Promise<OrderCallRow[]> {
  const { data, error } = await client
    .from("order_calls")
    .select("id, outcome, note, created_at, called_by")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getOrderTransfers(client: SupabaseClient<Database>, orderId: string): Promise<OrderTransferRow[]> {
  const { data, error } = await client
    .from("order_transfers")
    .select("id, amount, note, created_at, recorded_by, voided_at, void_reason")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Marks for the given orders, keyed by order id. An order missing from the view has no marks. */
export async function getOrderMarks(
  client: SupabaseClient<Database>,
  orderIds: string[],
): Promise<Map<string, OrderMarkRow>> {
  if (!orderIds.length) return new Map();
  const { data, error } = await client.from("order_marks").select(MARK_COLUMNS).in("order_id", orderIds);
  if (error) throw error;
  const marks = new Map<string, OrderMarkRow>();
  for (const row of data ?? []) {
    if (row.order_id) marks.set(row.order_id, row);
  }
  return marks;
}
