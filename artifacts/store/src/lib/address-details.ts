import { ADDRESS_DETAIL_KEYS, ADDRESS_DETAIL_MAX, type AddressDetailKey } from "@workspace/common";

// #500 (docs/archive/design-notes/delivery-v2-phase-2.md §3.4): building, entrance, floor, apartment and landmark on an order.
// Each is optional and at most 100 characters; only the text address stays required.

export { ADDRESS_DETAIL_KEYS, ADDRESS_DETAIL_MAX, type AddressDetailKey };
export type AddressDetails = Record<AddressDetailKey, string>;

export const EMPTY_ADDRESS_DETAILS: AddressDetails = { building: "", entrance: "", floor: "", apartment: "", landmark: "" };

/** The request field: only the filled details, trimmed; undefined when none is filled. */
export function addressDetailsBody(details: AddressDetails): Partial<AddressDetails> | undefined {
  const out: Partial<AddressDetails> = {};
  for (const key of ADDRESS_DETAIL_KEYS) {
    const value = details[key].trim();
    if (value) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

type Row = Partial<Record<AddressDetailKey, string | null | undefined>>;
type Translate = (key: "Delivery.detailBuilding" | "Delivery.detailEntrance" | "Delivery.detailFloor"
  | "Delivery.detailApartment" | "Delivery.detailLandmark") => string;

/** "Building 12A · Entrance 2 · Landmark: metro", only the filled parts; "" for an order without details. */
export function formatAddressDetails(row: Row | null | undefined, t: Translate): string {
  if (!row) return "";
  const parts: string[] = [];
  const add = (value: string | null | undefined, label: string, sep = " ") => {
    const v = value?.trim();
    if (v) parts.push(`${label}${sep}${v}`);
  };
  add(row.building, t("Delivery.detailBuilding"));
  add(row.entrance, t("Delivery.detailEntrance"));
  add(row.floor, t("Delivery.detailFloor"));
  add(row.apartment, t("Delivery.detailApartment"));
  add(row.landmark, t("Delivery.detailLandmark"), ": ");
  return parts.join(" · ");
}

/**
 * #627: the customer picked a place from the map search, so its name becomes the address: it is what the courier can
 * find. What they had typed is kept as the landmark when the landmark is empty and the picked name does not already hold
 * it, so nothing they wrote is lost.
 */
export function applyPickedPlace(typed: string, details: AddressDetails, picked: string, maxAddress = 250) {
  const address = picked.trim().slice(0, maxAddress);
  const before = typed.trim();
  const keep = before !== "" && !details.landmark.trim() && !address.toLowerCase().includes(before.toLowerCase());
  return {
    address,
    details: keep ? { ...details, landmark: before.slice(0, ADDRESS_DETAIL_MAX) } : details,
  };
}

/** No map pin and no house number in the text: the courier will likely have to call to find the place. */
export function isVagueAddress(address: string, hasPin: boolean): boolean {
  const text = address.trim();
  return text !== "" && !hasPin && !/\d/.test(text);
}

/**
 * Heading and street line for a saved address card. When there is no label, the city becomes the
 * heading and is omitted from the second line so it is never shown twice.
 */
export function formatSavedAddressCard(
  row: { label?: string | null; city?: string | null; address_line: string },
  fallbackLabel: string,
): { title: string; subtitle: string } {
  const label = row.label?.trim() || "";
  const city = row.city?.trim() || "";
  const line = row.address_line.trim();
  if (label) {
    return { title: label, subtitle: [city, line].filter(Boolean).join(", ") };
  }
  if (city) {
    return { title: city, subtitle: line };
  }
  return { title: fallbackLabel, subtitle: line };
}
