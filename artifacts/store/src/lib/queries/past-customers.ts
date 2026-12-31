import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { escapeIlike, normalizeAzPhone } from "@workspace/common";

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
const MIN_NAME_LETTERS = 2;

/** A typed or stored phone as one key: +994XXXXXXXXX for an Azerbaijani number, else the international digits. */
export function phoneKey(phone: string): string {
  const plain = phone.replace(/[\s()-]/g, "");
  return plain.startsWith("+") && !plain.startsWith("+994") ? plain : normalizeAzPhone(phone);
}

/**
 * How a typed text is matched. A phone typed in any spacing ("050 123", "+994 50 123") is matched by its digits without
 * 994 and the leading 0, and a phone order keeps the phone as the seller typed it ("+994 50 111 22 33"), so the digits
 * may have spaces, dashes or brackets between them in the order (a case-insensitive regex). Anything else is a part of
 * a name. Null when a phone has too few digits, or a name too few letters, to search.
 */
export function pastCustomerMatch(raw: string): { column: "customer_phone" | "customer_name"; op: "imatch" | "ilike"; pattern: string } | null {
  const text = raw.trim();
  if (/^[\d\s+()-]+$/.test(text) && /\d/.test(text)) {
    const digits = normalizeAzPhone(text).slice(4);
    return digits.length >= MIN_DIGITS ? { column: "customer_phone", op: "imatch", pattern: digits.split("").join("[^0-9]*") } : null;
  }
  return text.length >= MIN_NAME_LETTERS ? { column: "customer_name", op: "ilike", pattern: `%${escapeIlike(text)}%` } : null;
}

/** True when the text is enough to search: 3 digits of a phone, or 2 letters of a name. */
export const canSearchPastCustomers = (raw: string): boolean => pastCustomerMatch(raw) !== null;

/** One row per phone (spacing aside), in the order given (newest first), with the name and phone of its newest order. */
export function onePerPhone(rows: { customer_name: string; customer_phone: string; created_at: string }[]): PastCustomer[] {
  const seen = new Map<string, PastCustomer>();
  for (const row of rows) {
    const phone = row.customer_phone.trim();
    const name = row.customer_name.trim();
    const key = phoneKey(phone);
    if (!phone || !name || seen.has(key)) continue;
    seen.set(key, { name, phone, lastOrderAt: row.created_at });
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
    .filter(match.column, match.op, match.pattern)
    .order("created_at", { ascending: false })
    .limit(SCAN);
  if (error) throw error;
  return onePerPhone(data ?? []);
}
