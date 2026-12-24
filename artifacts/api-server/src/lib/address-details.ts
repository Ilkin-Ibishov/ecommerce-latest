import type { Json } from "@workspace/supabase-types";

// #500 (docs/design-notes/delivery-v2-phase-2.md §2.1, §3.4): building, entrance, floor, apartment and landmark travel
// to the placement functions as one object, p_address. The database trims each value and stores an empty one as null.

export const ADDRESS_DETAIL_KEYS = ["building", "entrance", "floor", "apartment", "landmark"] as const;
export type AddressDetailKey = (typeof ADDRESS_DETAIL_KEYS)[number];
export type AddressDetails = Partial<Record<AddressDetailKey, string | null>>;

/** #501: how an online order uses the customer's address book. */
export interface AddressBookChoice {
  /** The saved address the customer picked. */
  customerAddressId?: string | null;
  /** Save a newly typed address (ignored when a saved one was picked). */
  save?: boolean;
  label?: string | null;
  /** The city the customer chose, kept with the saved address. */
  city?: string | null;
  /** #287: a gift recipient's address, saved but never as the default. */
  gift?: boolean;
}

/** #502: the delivery pin the customer confirmed on the map (validated against Azerbaijan's box by the request schema). */
export interface DeliveryLocationInput {
  lat: number;
  lng: number;
  source: "autocomplete" | "pin";
  place_id?: string | null;
}

/**
 * The p_address argument for an order, or undefined when there is nothing to pass (the database keeps the details
 * null and touches no address book).
 */
export function addressArg(
  details: AddressDetails | null | undefined,
  book?: AddressBookChoice | null,
  location?: DeliveryLocationInput | null,
): Json | undefined {
  const out: Record<string, string | boolean | number> = {};
  for (const key of ADDRESS_DETAIL_KEYS) {
    const value = details?.[key]?.trim();
    if (value) out[key] = value;
  }
  if (book?.customerAddressId) {
    out.customer_address_id = book.customerAddressId;
  } else if (book?.save) {
    out.save = true;
    const label = book.label?.trim();
    if (label) out.label = label;
    const city = book.city?.trim();
    if (city) out.city = city;
    if (book.gift) out.gift = true;
  }
  if (location) {
    out.lat = location.lat;
    out.lng = location.lng;
    out.address_source = location.source;
    const placeId = location.place_id?.trim();
    if (placeId) out.place_id = placeId;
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
