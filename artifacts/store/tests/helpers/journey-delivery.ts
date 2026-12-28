import type { TestStore } from "../../../api-server/tests/helpers/test-store";
import type { AuthSession } from "../../../api-server/tests/helpers/auth";
import { apiAs } from "./journey-store";

/** A delivery method the owner added in Settings › Delivery (rules §4, S10), as the admin API answers it. */
export interface JourneyMethod {
  id: string;
  name: string;
  price: number;
}

/** The owner adds an own-courier method that reaches every city (`kind` own_courier, #492) through the admin API. */
export async function createOwnCourierMethod(
  store: TestStore, owner: AuthSession, spec: { name: string; price: number; etaMinDays?: number; etaMaxDays?: number },
): Promise<JourneyMethod> {
  const res = await apiAs<{ id: string; name: string; price: number }>(store, owner, "POST", "/admin/delivery-methods", {
    name: spec.name,
    price: spec.price,
    kind: "own_courier",
    reach_all: true,
    eta_min_days: spec.etaMinDays ?? 0,
    eta_max_days: spec.etaMaxDays ?? 1,
  });
  if (res.status !== 201) throw new Error(`[createOwnCourierMethod] ${res.status} ${JSON.stringify(res.body)}`);
  return { id: res.body.id, name: res.body.name, price: Number(res.body.price) };
}

/** One stock hold of an order line (rules §3: an order reserves at placement; courier assignment takes it out). */
export interface OrderHold {
  variantId: string;
  quantity: number;
  status: string;
  holdType: string;
}

/** The reservations of every line of `orderId`, by variant (reservations link to order_items, not to the order). */
export async function orderHolds(store: TestStore, orderId: string): Promise<OrderHold[]> {
  const { data: items, error } = await store.db.from("order_items").select("id").eq("order_id", orderId);
  if (error || !items) throw new Error(`[orderHolds] items: ${error?.message}`);
  const { data, error: resErr } = await store.db
    .from("reservations").select("variant_id, quantity, status, hold_type").in("order_item_id", items.map((i) => i.id));
  if (resErr || !data) throw new Error(`[orderHolds] reservations: ${resErr?.message}`);
  return data
    .map((r) => ({ variantId: r.variant_id as string, quantity: Number(r.quantity), status: r.status as string, holdType: r.hold_type as string }))
    .sort((a, b) => a.variantId.localeCompare(b.variantId));
}

/** The Asia/Baku calendar day `offset` days from today, as YYYY-MM-DD (rules §4: all delivery days are Baku days). */
export function bakuDay(offset = 0): string {
  return new Date(Date.now() + 4 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);
}
