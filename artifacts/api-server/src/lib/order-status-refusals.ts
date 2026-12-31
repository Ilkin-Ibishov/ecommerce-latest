import type { RpcErrorLike } from "./rpc";
import { shortOnHandItems } from "./order-stock-errors";

/**
 * PATCH /admin/orders/:id/status: the database refusals the route answers with its own status and body, checked in
 * the route's order. Null means the error is none of them and the route answers it through sendDbError (#914).
 */
export type OrderRefusal = { status: number; body: Record<string, unknown> };

/** The database names its own codes in the error code or, through some callers, only in the message. */
const codeOrMessage = (err: RpcErrorLike, code: string): boolean =>
  (err.code ?? "") === code || (err.message ?? "").includes(code);

/** set_order_delivery_fee: a fee sent without a status. */
export function deliveryFeeRefusal(err: RpcErrorLike): OrderRefusal | null {
  if (codeOrMessage(err, "ST050")) return { status: 404, body: { error: "not_found" } };
  if (codeOrMessage(err, "ST051")) return { status: 409, body: { error: "fee_closed" } };
  if (err.code === "DL010") return { status: 409, body: { error: "fee_from_delivery_method", code: "DL010" } };
  if (err.code === "22P02") return { status: 400, body: { error: "invalid_order_id" } };
  return null;
}

/** The status change (set_order_status, with a fee, with a delivery window, a pickup hand-over or a cancel). */
export function orderStatusRefusal(err: RpcErrorLike): OrderRefusal | null {
  const code = err.code ?? "";
  const msg = err.message ?? "";
  if (codeOrMessage(err, "ST070")) {
    return { status: 409, body: { error: "short_on_hand", code: "ST070", items: shortOnHandItems(err.details) } };
  }
  if (codeOrMessage(err, "ST071")) return { status: 400, body: { error: "invalid_refused_lines", code: "ST071" } };
  if (codeOrMessage(err, "ST050")) return { status: 404, body: { error: "not_found" } };
  if (codeOrMessage(err, "ST052")) return { status: 409, body: { error: "invalid_status_transition" } };
  if (codeOrMessage(err, "ST051")) return { status: 409, body: { error: "fee_closed" } };
  if (code === "ST053" || code === "23514" || msg.includes("ST053") || msg.includes("chk_orders_fee_before_dispatch")) {
    return { status: 409, body: { error: "delivery_fee_required" } };
  }
  // #497: an order on its way is cancelled by the owner with a reason.
  if (code === "DL039") return { status: 400, body: { error: "cancel_reason_required", code: "DL039" } };
  if (code === "DL044") return { status: 403, body: { error: "owner_only", code: "DL044" } };
  if (codeOrMessage(err, "ST054")) return { status: 400, body: { error: "actor_required" } };
  if (code === "22P02") return { status: 400, body: { error: "invalid_order_id" } };
  return null;
}
