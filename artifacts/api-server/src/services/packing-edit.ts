import { methodDeliveryFee } from "@workspace/order-pricing";
import type { EditOrderBody } from "@workspace/api-zod";
import type { z } from "zod";
import { loadDeliveryMethod } from "./delivery-methods";

type Body = z.infer<typeof EditOrderBody>;
type DbHandle = Parameters<typeof loadDeliveryMethod>[0];
export interface Refusal {
  status: number;
  body: { error: string; code?: string };
}

/**
 * #499 (BR-20, rules §4): while an order is preparing or ready_for_dispatch only the owner changes it (the change
 * writes stock off), only its lines change, and a save needs a reason, a stock reason and the customer's yes. A preview
 * needs only the lines.
 */
export function checkPackingEdit(body: Body, changesDelivery: boolean, role: string | undefined): Refusal | null {
  if (role !== "admin") return { status: 403, body: { error: "packing_edit_owner_only", code: "OR019" } };
  if (!body.items || body.contact || changesDelivery) return { status: 409, body: { error: "packing_edit_lines_only" } };
  if (body.preview) return null;
  if (!body.packing?.reason.trim()) return { status: 400, body: { error: "packing_reason_required", code: "OR017" } };
  if (body.packing.customer_agreed !== true) return { status: 400, body: { error: "customer_agreed_required" } };
  return null;
}

/**
 * The fee of a packed order: its own delivery method's price and "free over" for the new goods, as edit_packed_order
 * prices it (a method switched off since still prices the order it was chosen for). null keeps the order's fee.
 */
export async function packingMethodFee(db: DbHandle, methodId: string, goodsAfterDiscount: number): Promise<number | null> {
  const method = await loadDeliveryMethod(db, methodId);
  return method ? methodDeliveryFee(method, goodsAfterDiscount) : null;
}
