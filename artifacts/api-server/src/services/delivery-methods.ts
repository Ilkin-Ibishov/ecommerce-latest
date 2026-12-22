import { methodDeliveryFee } from "@workspace/order-pricing";
import type { DbHandle } from "../lib/store-db";

// S10 (design note s10-delivery §2, §4): the store's delivery methods as checkout, phone orders and edits need them.
// The database (apply_order_delivery) computes the fee again and stays the authority; this answers the fee the
// shopper or the seller is shown and refuses a choice the database would refuse, with the same reasons.

/** Who carries a method's orders (#492): the store's own courier, an outside service, post, or the shopper. */
export type DeliveryKind = "own_courier" | "external" | "post" | "pickup";

export interface DeliveryMethodRow {
  id: string;
  name: string;
  price: number;
  free_over: number | null;
  eta_min_days: number | null;
  eta_max_days: number | null;
  reach_all: boolean;
  is_pickup: boolean;
  kind: DeliveryKind;
  default_carrier_name: string | null;
  is_active: boolean;
  position: number;
  cities: string[];
}

const METHOD_COLUMNS =
  "id, name, price, free_over, eta_min_days, eta_max_days, reach_all, is_pickup, kind, default_carrier_name, is_active, position, delivery_method_cities(city)";

type RawMethod = {
  id: string;
  name: string;
  price: number | string;
  free_over: number | string | null;
  eta_min_days: number | null;
  eta_max_days: number | null;
  reach_all: boolean;
  is_pickup: boolean;
  kind: DeliveryKind;
  default_carrier_name: string | null;
  is_active: boolean;
  position: number;
  delivery_method_cities?: { city: string }[] | null;
};

function toRow(m: RawMethod): DeliveryMethodRow {
  return {
    id: m.id,
    name: m.name,
    price: Number(m.price),
    free_over: m.free_over === null ? null : Number(m.free_over),
    eta_min_days: m.eta_min_days,
    eta_max_days: m.eta_max_days,
    reach_all: m.reach_all,
    is_pickup: m.is_pickup,
    kind: m.kind,
    default_carrier_name: m.default_carrier_name,
    is_active: m.is_active,
    position: m.position,
    cities: (m.delivery_method_cities ?? []).map((c) => c.city).sort((a, b) => a.localeCompare(b, "az")),
  };
}

/** Every method of the request's store, switched-off ones included, in the owner's order. */
export async function loadDeliveryMethods(db: DbHandle): Promise<DeliveryMethodRow[]> {
  const { data, error } = await db.from("delivery_methods").select(METHOD_COLUMNS).order("position").order("name");
  if (error) throw error;
  return ((data ?? []) as unknown as RawMethod[]).map(toRow);
}

export async function loadDeliveryMethod(db: DbHandle, id: string): Promise<DeliveryMethodRow | null> {
  const { data, error } = await db.from("delivery_methods").select(METHOD_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? toRow(data as unknown as RawMethod) : null;
}

/** #506: the dates each switched-on method promises an order placed now; null for a method without days. */
export async function loadDeliveryWindows(db: DbHandle): Promise<Map<string, { promised_from: string | null; promised_to: string | null }>> {
  const { data, error } = await db.rpc("delivery_method_windows");
  if (error) throw error;
  return new Map((data ?? []).map((w) => [w.method_id, { promised_from: w.promised_from ?? null, promised_to: w.promised_to ?? null }]));
}

export interface DeliveryDay {
  date: string;
  /** null when the store has no hours of this kind; a full slot is listed but cannot be chosen. */
  slots: { id: string; start: string; end: string; full: boolean }[] | null;
}

/** #508: the days a customer can choose for a method, up to 30 days ahead. Empty for an unknown or switched-off one. */
export async function loadDeliveryDays(db: DbHandle, methodId: string): Promise<DeliveryDay[]> {
  const { data, error } = await db.rpc("delivery_day_options", { p_method: methodId });
  if (error) throw error;
  return (data ?? []).map((d) => ({ date: d.day, slots: d.slots as unknown as DeliveryDay["slots"] }));
}

export function reaches(method: DeliveryMethodRow, city: string): boolean {
  return method.reach_all || method.cities.includes(city);
}

export type DeliveryChoice =
  /** The store has no method at all: the old fee rule (site settings) still applies. */
  | { kind: "legacy" }
  | { kind: "ok"; fee: number; method: DeliveryMethodRow; city: string | null }
  | { kind: "refused"; status: number; body: { error: string; code?: string } };

const refused = (status: number, error: string, code?: string): DeliveryChoice => ({
  kind: "refused",
  status,
  body: code ? { error, code } : { error },
});

/**
 * Checks a city and method against the store's methods and answers the fee for these goods (after discount).
 * A store with methods but none switched on takes no orders (DL005). Pickup needs no city (#508).
 */
export function chooseDelivery(
  methods: DeliveryMethodRow[],
  city: string | null | undefined,
  methodId: string | null | undefined,
  goodsAfterDiscount: number,
): DeliveryChoice {
  if (methods.length === 0) return { kind: "legacy" };
  if (!methods.some((m) => m.is_active)) return refused(409, "no_delivery_method", "DL005");
  if (!methodId) return refused(400, "delivery_required");
  const method = methods.find((m) => m.id === methodId && m.is_active);
  if (!method) return refused(400, "delivery_method_unavailable", "DL002");
  if (!city && !method.is_pickup) return refused(400, "delivery_required");
  if (city && !reaches(method, city)) return refused(400, "delivery_method_unavailable", "DL003");
  return { kind: "ok", fee: methodDeliveryFee(method, goodsAfterDiscount), method, city: city || null };
}

