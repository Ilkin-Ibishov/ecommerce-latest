import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { escapeIlike } from "@workspace/common";

// #930: the earlier customers of this store, found in its own orders (online, phone and WhatsApp), so a seller taking a
// repeat customer's call picks them instead of typing the name and phone again. It reads `orders` with the same client
// and RLS as the admin orders list, so it shows nothing that list does not.

/** One earlier customer: the phone, the name on their latest order, and when that order was placed. */
export interface PastCustomer {
  name: string;
  phone: string;
  lastOrderAt: string;
}

/** Recent orders read per search, enough for a shop's tens of orders a day; the newest one per phone wins. */
const SCAN = 50;
export const PAST_CUSTOMERS_SHOWN = 6;
const MIN_DIGITS = 3;

/**
 * What a typed text is matched by: the digits of a phone typed in any spacing ("050 123", "+994 50 123" → "50123",
 * since orders keep the phone as +994XXXXXXXXX), else a part of a name. Null when a phone has too few digits to search.
 */
export function pastCustomerMatch(raw: string): { column: "customer_phone" | "customer_name"; pattern: string } | null {
  const text = raw.trim();
  if (/^[\d\s+()-]+$/.test(text) && /\d/.test(text)) {
    let digits = text.replace(/\D/g, "");
    if (digits.startsWith("994")) digits = digits.slice(3);
    if (digits.startsWith("0")) digits = digits.slice(1);
    return digits.length >= MIN_DIGITS ? { column: "customer_phone", pattern: `%${digits}%` } : null;
  }
  return text ? { column: "customer_name", pattern: `%${escapeIlike(text)}%` } : null;
}

/** One row per phone, in the order given (newest first), with the name of that phone's newest order. */
export function onePerPhone(rows: { customer_name: string; customer_phone: string; created_at: string }[]): PastCustomer[] {
  const seen = new Map<string, PastCustomer>();
  for (const row of rows) {
    const phone = row.customer_phone.trim();
    const name = row.customer_name.trim();
    if (!phone || !name || seen.has(phone)) continue;
    seen.set(phone, { name, phone, lastOrderAt: row.created_at });
  }
  return [...seen.values()].slice(0, PAST_CUSTOMERS_SHOWN);
}

/** The store's earlier customers whose name or phone matches. Throws on a failed read, which is not "nobody found". */
export async function findPastCustomers(client: SupabaseClient<Database>, raw: string): Promise<PastCustomer[]> {
  const match = pastCustomerMatch(raw);
  if (!match) return [];
  const { data, error } = await client
    .from("orders")
    .select("customer_name, customer_phone, created_at")
    .ilike(match.column, match.pattern)
    .order("created_at", { ascending: false })
    .limit(SCAN);
  if (error) throw error;
  return onePerPhone(data ?? []);
}
