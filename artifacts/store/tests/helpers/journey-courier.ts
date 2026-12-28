import type { TestStore } from "../../../api-server/tests/helpers/test-store";
import type { AuthSession } from "../../../api-server/tests/helpers/auth";
import { generatePhone } from "../../../api-server/tests/helpers/isolation";
import { apiAs, createStoreUser } from "./journey-store";
import type { JourneyProduct } from "./journey-catalog";

/**
 * Courier preconditions for journey E2E (rules §4 couriers, §6 courier cash), all through the admin and courier APIs:
 * a named courier, a cash-on-delivery phone order given to them, the cash box started, and what a courier holds.
 */
export interface CourierOrder {
  id: string;
  orderNumber: number;
  itemId: string;
  quantity: number;
  /** Goods plus fee, in AZN, as the order row keeps it. */
  total: number;
  customerName: string;
  customerPhone: string;
}

async function ok<T>(label: string, call: Promise<{ status: number; body: T }>, expected = [200, 201]): Promise<T> {
  const res = await call;
  if (!expected.includes(res.status)) throw new Error(`[${label}] ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

/** A store user with the courier role and a name the owner's courier pickers show. */
export async function createCourier(store: TestStore, fullName: string): Promise<AuthSession> {
  const session = await createStoreUser(store, "courier");
  const { error } = await store.db.from("users").update({ full_name: fullName }).eq("id", session.userId);
  if (error) throw new Error(`[createCourier] full_name: ${error.message}`);
  return session;
}

/**
 * A phone order (starts phone_verified, rules §4) for `quantity` of `product`, with the owner's typed delivery fee
 * (needed before a courier, ST053), paid on delivery. `fee` is a string with qəpik, the way the order page sends it.
 */
export async function placeCodOrder(
  store: TestStore, owner: AuthSession, spec: { product: JourneyProduct; price: number; quantity: number; fee: string; customerName: string },
): Promise<CourierOrder> {
  const customerPhone = generatePhone();
  const placed = await ok("placeCodOrder", apiAs<{ order_id: string }>(store, owner, "POST", "/admin/orders/manual", {
    source: "phone", customer_name: spec.customerName, customer_phone: customerPhone, delivery_address: "Nizami küç. 10",
    items: [{ product_id: spec.product.id, quantity: spec.quantity }],
    displayed_total: Math.round(spec.price * spec.quantity * 100) / 100,
  }));
  await ok("placeCodOrder fee", apiAs(store, owner, "PATCH", `/admin/orders/${placed.order_id}/status`, { delivery_fee_azn: spec.fee }));
  const { data, error } = await store.db.from("orders")
    .select("order_number, total_azn, order_items(id)").eq("id", placed.order_id).single();
  if (error || !data) throw new Error(`[placeCodOrder] read: ${error?.message}`);
  return {
    id: placed.order_id, orderNumber: data.order_number as number, itemId: data.order_items[0]!.id,
    quantity: spec.quantity, total: Number(data.total_azn), customerName: spec.customerName, customerPhone,
  };
}

/** The owner or a seller gives the order to the courier; it moves to ready_for_dispatch (rules §4). */
export function giveToCourier(store: TestStore, staff: AuthSession, orderId: string, courierId: string) {
  return apiAs<{ error?: string; code?: string }>(store, staff, "POST", `/admin/orders/${orderId}/courier`, { courier_id: courierId });
}

/** What the courier holds for delivered orders not yet handed over, in qəpik, and those orders (Pul v2 "Alınacaq pul"). */
export async function courierHolding(store: TestStore, owner: AuthSession, courierId: string): Promise<{ cents: number; orderIds: string[] }> {
  const body = await ok("courierHolding", apiAs<{ items: { order_id: string; due: number }[] }>(
    store, owner, "GET", `/admin/couriers/${courierId}/orders-to-settle`));
  return { cents: body.items.reduce((s, o) => s + Math.round(Number(o.due) * 100), 0), orderIds: body.items.map((o) => o.order_id) };
}

/** The courier takes the order out and marks it delivered through the courier API (a precondition, not a UI step). */
export async function deliverByApi(store: TestStore, courier: AuthSession, orderId: string): Promise<void> {
  for (const status of ["shipped", "delivered"]) {
    await ok(`deliverByApi ${status}`, apiAs(store, courier, "POST", `/courier/orders/${orderId}/status`, { status }));
  }
}
