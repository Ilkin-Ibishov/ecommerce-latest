import type { DbHandle } from "./store-db";
import type { Database } from "@workspace/supabase-types";

/**
 * Typed RPC wrappers (R16.3 / design §12).
 *
 * Centralizes every Supabase RPC call behind a typed, named function so call
 * sites stay clean and the project's "stock-change-via-RPC" steering rule is
 * honored in one place. Each wrapper invokes the SAME underlying Postgres RPC
 * with IDENTICAL args as today's inline call sites (R16.4):
 *   - decrementStockSafe → `decrement_stock_safe` { p_product_id, p_qty }
 *       (matches routes/orders.ts)
 *   - incrementStock     → `increment_stock`      { p_product_id, p_qty }
 *       (matches routes/admin.ts)
 *   - setProductStockSafe → `set_product_stock_safe` { p_product_id, p_target_stock, ... }
 *       (matches routes/admin/products.ts)
 *   - searchProducts     → `search_products`      { query_text, lang_code }
 *       (matches storefront SearchPage.tsx)
 *
 * This module only defines the wrappers; call-site migration is task 17.5.
 */

/**
 * Atomically decrement product stock via the `decrement_stock_safe` RPC.
 * Mirrors the inline call in routes/orders.ts exactly.
 */
export async function decrementStockSafe(
  c: DbHandle,
  productId: string,
  qty: number,
): Promise<{ error: unknown }> {
  const { error } = await c.rpc("decrement_stock_safe", {
    p_product_id: productId,
    p_qty: qty,
  });
  return { error };
}

/**
 * Atomically increment product stock via the `increment_stock` RPC.
 * Mirrors the inline call in routes/admin.ts exactly.
 */
export async function incrementStock(
  c: DbHandle,
  productId: string,
  qty: number,
  referenceId?: string,
): Promise<{ error: unknown }> {
  const { error } = await c.rpc("increment_stock", {
    p_product_id: productId,
    p_qty: qty,
    ...(referenceId !== undefined ? { p_reference_id: referenceId } : {}),
  });
  return { error };
}

/**
 * Atomically adjust variant stock to an absolute target level via `set_product_stock_safe` RPC.
 * Acquires a row lock (FOR UPDATE), computes the delta, and records the movement within one transaction.
 */
export async function setProductStockSafe(
  c: DbHandle,
  productId: string,
  targetStock: number,
  actorId?: string,
  reason?: string,
  note?: string,
): Promise<{ data: number | null; error: unknown }> {
  const { data, error } = await c.rpc("set_product_stock_safe", {
    p_product_id: productId,
    p_target_stock: targetStock,
    p_actor_id: actorId,
    p_reason: reason,
    p_note: note,
  });
  return {
    data: typeof data === "number" ? data : data !== null && data !== undefined ? Number(data) : null,
    error,
  };
}

/**
 * Full-text product search via the `search_products` RPC.
 * Mirrors the inline call in storefront SearchPage.tsx exactly:
 * `rpc("search_products", { query_text, lang_code })`.
 *
 * `search_products` IS present in the generated `Functions` type, so this call
 * is fully typed (no cast). The underlying RPC requires both `query_text` and
 * `lang_code`, so `locale` is accepted to preserve identical args (R16.4); the
 * design §12 sketch (`searchProducts(c, term)`) is widened by this required
 * parameter.
 */
export async function searchProducts(
  c: DbHandle,
  term: string,
  locale: string,
): Promise<{ data: unknown; error: unknown }> {
  const { data, error } = await c.rpc("search_products", {
    query_text: term,
    lang_code: locale,
  });
  return { data, error };
}

/**
 * Atomically record final payment and fulfil reservation via `fulfil_reservation` RPC (C2).
 * S4: the pick-up is a till sale at the agreed price (counter sale, line, payment for the final amount,
 * counter_sale movement), written in one database transaction.
 */
export async function fulfilReservation(
  c: DbHandle,
  reservationId: string,
  actorId: string,
  finalPayment: number = 0,
  paymentMethod: "cash" | "card" = "cash",
): Promise<{ data: unknown; error: unknown }> {
  const { data, error } = await c.rpc("fulfil_reservation", {
    p_reservation_id: reservationId,
    p_actor_id: actorId,
    p_final_payment: finalPayment,
    p_payment_method: paymentMethod,
  });
  return { data, error };
}

export interface SetOrderStatusResult {
  old_status: string;
  new_status: string;
  delivery_fee_azn: number | null;
  total_azn: number;
  restocked_count: number;
}

/** set_order_status_with_fee adds the fee before and after (S4 audit finding 6). */
export interface SetOrderStatusWithFeeResult extends SetOrderStatusResult {
  old_fee: number | null;
  new_fee: number | null;
}

export interface RpcErrorLike {
  code?: string;
  message?: string;
  /** Postgres DETAIL; ST070 carries the short items as a JSON array (S4). */
  details?: string;
}

interface RpcCaller {
  rpc: (
    fn: string,
    params: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: RpcErrorLike | null }>;
}

function callRpc(
  c: DbHandle,
  fn: string,
  params: Record<string, unknown>,
): Promise<{ data: unknown; error: RpcErrorLike | null }> {
  return (c as unknown as RpcCaller).rpc(fn, params);
}

/**
 * Atomically transition an order's status and write order_status_history. S4: the order's stock steps run in the
 * same call (holds fulfilled and online_sale at ready_for_dispatch, holds released at an early cancel, units with
 * the courier at a later cancel, a refusal or refused lines); orders placed before S4 restock as before.
 */
export async function setOrderStatus(
  c: DbHandle,
  orderId: string,
  status: string,
  actorId: string,
  refusedLines?: { item_id: string; quantity: number }[],
): Promise<{ data: SetOrderStatusResult | null; error: RpcErrorLike | null }> {
  const { data, error } = await callRpc(c, "set_order_status", {
    p_order: orderId,
    p_status: status,
    p_actor: actorId,
    ...(refusedLines !== undefined ? { p_refused: refusedLines } : {}),
  });
  if (error) {
    return { data: null, error };
  }
  const row = firstRow(data);
  if (!row) {
    return { data: null, error: { message: "Empty response from set_order_status" } };
  }
  return { data: statusResult(row), error: null };
}

/**
 * #497 (FR-07, BR-16): the owner's cancel with its reason, from any status a cancel is allowed from (an order on its
 * way included); the database records the reason and who cancelled, then runs set_order_status's cancel steps.
 */
export async function cancelOrder(
  c: DbHandle,
  orderId: string,
  actorId: string,
  reason: string,
): Promise<{ data: SetOrderStatusResult | null; error: RpcErrorLike | null }> {
  const { data, error } = await callRpc(c, "cancel_order", { p_order: orderId, p_actor: actorId, p_reason: reason });
  if (error) {
    return { data: null, error };
  }
  const row = firstRow(data);
  if (!row) {
    return { data: null, error: { message: "Empty response from cancel_order" } };
  }
  return { data: statusResult(row), error: null };
}

/**
 * S7 (#346): hands a pickup order over at the shop with how the customer paid (cash counts into the cash box), then
 * moves it to delivered with set_order_status's stock steps, in one transaction (set_pickup_order_delivered).
 */
export async function setPickupOrderDelivered(
  c: DbHandle,
  orderId: string,
  method: "cash" | "card",
  actorId: string,
): Promise<{ data: SetOrderStatusResult | null; error: RpcErrorLike | null }> {
  const { data, error } = await callRpc(c, "set_pickup_order_delivered", { p_order: orderId, p_method: method, p_actor: actorId });
  if (error) return { data: null, error };
  const row = firstRow(data);
  if (!row) return { data: null, error: { message: "Empty response from set_pickup_order_delivered" } };
  return { data: statusResult(row), error: null };
}

const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function firstRow(data: unknown): Record<string, unknown> | null {
  const raw = Array.isArray(data) ? data[0] : data;
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
}

function statusResult(row: Record<string, unknown>): SetOrderStatusResult {
  return {
    old_status: String(row.old_status),
    new_status: String(row.new_status),
    delivery_fee_azn: numOrNull(row.delivery_fee_azn),
    total_azn: Number(row.total_azn),
    restocked_count: Number(row.restocked_count ?? 0),
  };
}

/**
 * Sets the delivery fee and changes the status in one transaction (S4 audit finding 6): a refused step (ST070
 * short on hand, ST052, ST051 fee closed, ...) rolls both back, so the order keeps its fee and total.
 */
export async function setOrderStatusWithFee(
  c: DbHandle,
  orderId: string,
  status: string,
  actorId: string,
  fee: number,
  refusedLines?: { item_id: string; quantity: number }[],
): Promise<{ data: SetOrderStatusWithFeeResult | null; error: RpcErrorLike | null }> {
  const { data, error } = await callRpc(c, "set_order_status_with_fee", {
    p_order: orderId,
    p_status: status,
    p_actor: actorId,
    p_fee: fee,
    ...(refusedLines !== undefined ? { p_refused: refusedLines } : {}),
  });
  if (error) {
    return { data: null, error };
  }
  const row = firstRow(data);
  if (!row) {
    return { data: null, error: { message: "Empty response from set_order_status_with_fee" } };
  }
  return { data: { ...statusResult(row), old_fee: numOrNull(row.old_fee), new_fee: numOrNull(row.new_fee) }, error: null };
}

export interface CreateReservationRpcParams {
  variantId: string;
  quantity: number;
  customerName: string;
  customerPhone: string;
  agreedPrice: number;
  paidAmount: number;
  holdType: string;
  notes: string | null;
  expiresAt: string | null;
  actorId: string;
  /** S7: how the first deposit was paid; only cash enters the cash box. */
  paymentMethod?: "cash" | "card" | "card_to_card";
}

/**
 * Atomically lock the variant row, verify available stock, and insert a reservation.
 */
export async function createReservation(
  c: DbHandle,
  params: CreateReservationRpcParams,
): Promise<{ data: Record<string, unknown> | null; error: RpcErrorLike | null }> {
  const { data, error } = await callRpc(c, "create_reservation", {
    p_variant_id: params.variantId,
    p_quantity: params.quantity,
    p_customer_name: params.customerName,
    p_customer_phone: params.customerPhone,
    p_agreed_price: params.agreedPrice,
    p_paid_amount: params.paidAmount,
    p_hold_type: params.holdType,
    p_notes: params.notes,
    p_expires_at: params.expiresAt,
    p_actor_id: params.actorId,
    p_payment_method: params.paymentMethod ?? "cash",
  });
  return {
    data: (data as Record<string, unknown> | null) ?? null,
    error: error ?? null,
  };
}

/**
 * Atomically lock the reservation row and increment paid_amount.
 */
export async function recordReservationPayment(
  c: DbHandle,
  reservationId: string,
  amount: number,
  actorId: string,
  paymentMethod: "cash" | "card" | "card_to_card" = "cash",
): Promise<{ data: Record<string, unknown> | null; error: RpcErrorLike | null }> {
  const { data, error } = await callRpc(c, "record_reservation_payment", {
    p_reservation_id: reservationId,
    p_amount: amount,
    p_actor_id: actorId,
    p_payment_method: paymentMethod,
  });
  return {
    data: (data as Record<string, unknown> | null) ?? null,
    error: error ?? null,
  };
}

/**
 * Atomically lock the reservation row and update agreed_price.
 */
export async function updateReservationPrice(
  c: DbHandle,
  reservationId: string,
  agreedPrice: number,
  actorId: string,
): Promise<{ data: Record<string, unknown> | null; error: RpcErrorLike | null }> {
  const { data, error } = await callRpc(c, "update_reservation_price", {
    p_reservation_id: reservationId,
    p_agreed_price: agreedPrice,
    p_actor_id: actorId,
  });
  return {
    data: (data as Record<string, unknown> | null) ?? null,
    error: error ?? null,
  };
}

/** S4 courier unit actions: each returns the line's order_courier_balances row as JSON. */
export type CourierUnitAction = "receive_courier_units" | "mark_courier_units_not_returned" | "waive_courier_owed";

export async function courierUnitAction(
  c: DbHandle,
  fn: CourierUnitAction,
  itemId: string,
  actorId: string,
  arg: { quantity: number } | { note: string },
): Promise<{ data: Record<string, unknown> | null; error: RpcErrorLike | null }> {
  const params: Record<string, unknown> =
    "note" in arg
      ? { p_item_id: itemId, p_note: arg.note, p_actor_id: actorId }
      : { p_item_id: itemId, p_quantity: arg.quantity, p_actor_id: actorId };
  const { data, error } = await callRpc(c, fn, params);
  if (error) return { data: null, error };
  return { data: data && typeof data === "object" ? (data as Record<string, unknown>) : null, error: null };
}
