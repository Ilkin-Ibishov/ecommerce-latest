import type { Json } from "@workspace/supabase-types";
import type { DbHandle } from "./store-db";
import { isDuplicateOf } from "./idempotency";
import { normalizePhone, validateAzPhone } from "./otp";
import { scheduleArg, type DeliveryTimeInput } from "./delivery-time";
import { addressArg, type AddressBookChoice, type AddressDetails, type DeliveryLocationInput } from "./address-details";
import type { OrderRecipientArg } from "./order-recipient";

export interface PlaceOrderInput {
  orderId: string;
  userId: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  /** #500: building, entrance, floor, apartment, landmark (each optional). */
  addressDetails?: AddressDetails | null;
  /** #501: the saved address picked, or whether to save the typed one. */
  addressBook?: AddressBookChoice | null;
  /** #502: the confirmed map pin, if any. */
  location?: DeliveryLocationInput | null;
  notes: string | null;
  subtotal: number;
  discount: number;
  deliveryFee: number | null;
  total: number;
  couponId: string | null;
  /** Priced lines: product_id, variant_id, quantity and the *_snapshot / line_total columns. */
  items: Record<string, unknown>[];
  /** S10: city and method on a store with delivery methods (place_order_with_delivery); null keeps place_order. */
  delivery?: { city: string | null; methodId: string } | null;
  /** #508: when the customer wants the order; only a store with delivery methods asks. */
  deliveryTime?: DeliveryTimeInput | null;
  /** #287: the order is a gift (place_recipient_order writes the gift row in the same transaction). */
  gift?: OrderRecipientArg | null;
}

export type PlaceOrderResult =
  | { ok: true }
  | { ok: false; status: number; body: Record<string, unknown>; duplicate?: true };


interface RpcError {
  code?: string;
  message?: string;
}

function mapError(err: RpcError): PlaceOrderResult | null {
  const msg = err.message ?? "";
  if (msg.includes("coupon_user_limit")) {
    return { ok: false, status: 400, body: { error: "Coupon usage limit reached for your account", code: "coupon_usage_limit" } };
  }
  if (msg.includes("coupon_limit")) {
    return { ok: false, status: 400, body: { error: "Coupon usage limit exceeded", code: "coupon_usage_limit" } };
  }
  if (msg.includes("coupon_unavailable")) {
    return { ok: false, status: 400, body: { error: "Coupon is no longer available", code: "coupon_unavailable" } };
  }
  // S10: the method's fee moved since the quote (DL004), or the method no longer reaches the city (DL001-DL003).
  if (err.code === "DL004") return { ok: false, status: 409, body: { error: "total_changed", code: "DL004" } };
  if (err.code === "DL001" || err.code === "DL002" || err.code === "DL003") {
    return { ok: false, status: 400, body: { error: "delivery_method_unavailable", code: err.code } };
  }
  // #508: the chosen day or hours are not possible (any more). The customer stays on the page and picks again.
  if (err.code === "OR020") return { ok: false, status: 400, body: { error: "delivery_date_too_far", code: "OR020" } };
  if (err.code === "OR021") return { ok: false, status: 409, body: { error: "delivery_date_unavailable", code: "OR021" } };
  if (err.code === "OR022") return { ok: false, status: 409, body: { error: "delivery_slot_full", code: "OR022" } };
  // #287: the store's gift module is off, the gift asks for what the store does not allow, or the method is pickup.
  if (err.code === "OR027") return { ok: false, status: 400, body: { error: "recipient_order_unavailable", code: "OR027" } };
  if (err.code === "OR028") return { ok: false, status: 400, body: { error: "recipient_invalid", code: "OR028" } };
  if (err.code === "OR029") return { ok: false, status: 400, body: { error: "recipient_needs_delivery", code: "OR029" } };
  // F-07 (#440): per-user pending online order cap (3).
  if (err.code === "OR014" || msg.includes("OR014") || msg.includes("Too many pending orders")) {
    return { ok: false, status: 429, body: { error: "too_many_pending_orders", code: "OR014" } };
  }
  // The database text names variant ids and stock levels; the shopper only needs to know it is out of stock (AR-18).
  if (typeof err.code === "string" && /^ST\d{3}$/.test(err.code)) {
    return { ok: false, status: 409, body: { error: "Out of stock" } };
  }
  return null;
}

/**
 * Resolves the signed-in user's verified phone from `public.users.phone`, failing
 * closed when absent so checkout never trusts a client-supplied phone number (#440 / F-07).
 */
export async function resolveVerifiedUserPhone(
  db: DbHandle,
  userId: string,
): Promise<{ ok: true; phone: string } | { ok: false; status: number; body: Record<string, unknown> }> {
  const { data: userProfile, error } = await db
    .from("users")
    .select("phone")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  const rawPhone = typeof userProfile?.phone === "string" ? userProfile.phone.trim() : "";
  if (!rawPhone) {
    return { ok: false, status: 400, body: { error: "verified_phone_required" } };
  }
  const normalized = normalizePhone(rawPhone);
  return { ok: true, phone: validateAzPhone(normalized) ? normalized : rawPhone };
}

/**
 * Places an order through the `place_order` database function (`place_order_with_delivery` with a city and method): stock, order, items, status history and coupon
 * redemption commit together or not at all. Unknown errors are thrown (central handler -> 500).
 */
export async function placeOrder(db: DbHandle, input: PlaceOrderInput): Promise<PlaceOrderResult> {
  const args = {
    p_order_id: input.orderId,
    p_user_id: input.userId,
    p_customer_name: input.customerName,
    p_customer_phone: input.customerPhone,
    p_delivery_address: input.deliveryAddress,
    p_notes: input.notes ?? undefined,
    p_subtotal: input.subtotal,
    p_discount: input.discount,
    p_delivery_fee: input.deliveryFee ?? undefined,
    p_total: input.total,
    p_coupon_id: input.couponId ?? undefined,
    p_items: input.items as unknown as Json,
    p_address: addressArg(input.addressDetails, input.addressBook
      ? { ...input.addressBook, city: input.addressBook.city ?? input.delivery?.city ?? null }
      : null, input.location ?? null),
  };
  const delivery = input.delivery
    ? { p_city: input.delivery.city ?? undefined, p_method: input.delivery.methodId, p_schedule: scheduleArg(input.deliveryTime) }
    : null;
  const { error } = input.gift
    ? await db.rpc("place_recipient_order", { ...args, ...delivery, p_recipient: input.gift as unknown as Json })
    : delivery
      ? await db.rpc("place_order_with_delivery", { ...args, ...delivery, p_city: input.delivery!.city })
      : await db.rpc("place_order", args);
  if (!error) return { ok: true };
  const err = error as RpcError;
  // A retry with the same Idempotency-Key reaches the orders primary key; the whole call rolled back (AR-13).
  if (isDuplicateOf(err, "orders_pkey")) {
    return { ok: false, status: 409, body: { error: "idempotency_conflict" }, duplicate: true };
  }
  const mapped = mapError(err);
  if (mapped) return mapped;
  throw error;
}
