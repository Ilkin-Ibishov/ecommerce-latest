import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@workspace/supabase-types";

// #287 G3: the gift part of an order (order_recipients), read by the team under RLS (orders.view). Written once by
// place_recipient_order with the order; nothing here changes it.
export type OrderRecipientRow = Pick<
  Tables<"order_recipients">,
  "recipient_name" | "recipient_phone" | "card_text" | "card_from" | "hide_prices" | "payer" | "call_first"
>;

/** The order's gift row, or null for an ordinary order. */
export async function getOrderRecipient(client: SupabaseClient<Database>, orderId: string): Promise<OrderRecipientRow | null> {
  const { data, error } = await client
    .from("order_recipients")
    .select("recipient_name, recipient_phone, card_text, card_from, hide_prices, payer, call_first")
    .eq("order_id", orderId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

/** Which of the given orders are gifts, and which hide their prices (the "Sürpriz" badge). */
export async function getOrderRecipientFlags(
  client: SupabaseClient<Database>,
  orderIds: string[],
): Promise<Map<string, { hidePrices: boolean }>> {
  if (!orderIds.length) return new Map();
  const { data, error } = await client.from("order_recipients").select("order_id, hide_prices").in("order_id", orderIds);
  if (error) throw error;
  return new Map((data ?? []).map((row) => [row.order_id, { hidePrices: row.hide_prices }]));
}
