import type { Json } from "@workspace/supabase-types";

// #500 (docs/design-notes/delivery-v2-phase-2.md §2.1, §3.4): building, entrance, floor, apartment and landmark travel
// to the placement functions as one object, p_address. The database trims each value and stores an empty one as null.

export const ADDRESS_DETAIL_KEYS = ["building", "entrance", "floor", "apartment", "landmark"] as const;
export type AddressDetailKey = (typeof ADDRESS_DETAIL_KEYS)[number];
export type AddressDetails = Partial<Record<AddressDetailKey, string | null>>;

/** The p_address argument for an order, or undefined when no detail was given (the database keeps them null). */
export function addressArg(details: AddressDetails | null | undefined): Json | undefined {
  if (!details) return undefined;
  const out: Record<string, string> = {};
  for (const key of ADDRESS_DETAIL_KEYS) {
    const value = details[key]?.trim();
    if (value) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The order's details as the API returns them, or null when none is filled. */
export function addressDetailsOf(row: Partial<Record<AddressDetailKey, string | null>>): AddressDetails | null {
  const out: AddressDetails = {};
  let any = false;
  for (const key of ADDRESS_DETAIL_KEYS) {
    const value = row[key] ?? null;
    out[key] = value;
    if (value) any = true;
  }
  return any ? out : null;
}
