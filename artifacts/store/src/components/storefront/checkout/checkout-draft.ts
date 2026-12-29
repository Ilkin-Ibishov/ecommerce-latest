import { EMPTY_ADDRESS_DETAILS, ADDRESS_DETAIL_KEYS, type AddressDetails } from "@/lib/address-details";
import type { OrderDeliveryAnswers } from "@/components/delivery/useOrderDelivery";
import { NO_DELIVERY_TIME, type DeliveryTimeAnswer } from "@/lib/delivery-time";
import { isInAzerbaijan, type DeliveryPin } from "@/lib/maps/location";

/**
 * What the customer typed at checkout, kept in sessionStorage. A language switch, and a phone that reloads the page
 * while the customer reads the code in WhatsApp (#588), bring all of it back: the city, the method, the address
 * details and the pin too, since the order is sent right after the code.
 */
const DRAFT_KEY = "checkout_form_draft";

export interface CheckoutForm {
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  notes: string;
}

/** #508: pickup or delivery, the city and method, and when (`OrderDeliveryAnswers`), with the rest of the form. */
export interface CheckoutDraft extends OrderDeliveryAnswers {
  form: CheckoutForm;
  details: AddressDetails;
  pin: DeliveryPin | null;
  savedAddressId: string;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function readPin(value: unknown): DeliveryPin | null {
  if (typeof value !== "object" || value === null) return null;
  const { lat, lng, source, placeId } = value as Record<string, unknown>;
  if (typeof lat !== "number" || typeof lng !== "number" || !isInAzerbaijan({ lat, lng })) return null;
  return {
    lat,
    lng,
    source: source === "autocomplete" ? "autocomplete" : "pin",
    ...(typeof placeId === "string" ? { placeId } : {}),
  };
}

function readTime(value: unknown): DeliveryTimeAnswer {
  if (typeof value !== "object" || value === null) return NO_DELIVERY_TIME;
  const { choice, date, slot_id } = value as Record<string, unknown>;
  if (choice === "asap") return { choice, date: text(date) };
  // #617: the hours are kept too; checkout drops them if the day no longer offers them.
  return choice === "date" ? { choice, date: text(date), ...(text(slot_id) ? { slot_id: text(slot_id) } : {}) } : NO_DELIVERY_TIME;
}

export function loadCheckoutDraft(): CheckoutDraft {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}");
    if (typeof parsed === "object" && parsed !== null) saved = parsed as Record<string, unknown>;
  } catch { /* an unreadable draft is an empty one */ }
  const details = (typeof saved.details === "object" && saved.details !== null ? saved.details : {}) as Record<string, unknown>;
  return {
    form: {
      customer_name: text(saved.customer_name),
      customer_phone: text(saved.customer_phone),
      delivery_address: text(saved.delivery_address),
      notes: text(saved.notes),
    },
    way: saved.way === "pickup" || saved.way === "delivery" ? saved.way : "",
    time: readTime(saved.time),
    city: text(saved.city),
    methodId: text(saved.methodId),
    savedAddressId: text(saved.savedAddressId),
    details: ADDRESS_DETAIL_KEYS.reduce<AddressDetails>(
      (all, key) => ({ ...all, [key]: text(details[key]) }),
      EMPTY_ADDRESS_DETAILS,
    ),
    pin: readPin(saved.pin),
  };
}

export function saveCheckoutDraft({ form, ...rest }: CheckoutDraft): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...form, ...rest }));
  } catch { /* private mode: the form simply does not survive a reload */ }
}

export function clearCheckoutDraft(): void {
  try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}
