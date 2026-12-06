import type { SupabaseClient } from "@supabase/supabase-js";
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
 *   - decrementOrderStock → `decrement_order_stock` { p_order_id, p_lines, p_actor_id }
 *       (matches routes/orders.ts multi-item orders)
 *   - incrementStock     → `increment_stock`      { p_product_id, p_qty }
 *       (matches routes/admin.ts)
 *   - setProductStockSafe → `set_product_stock_safe` { p_product_id, p_target_stock, ... }
 *       (matches routes/admin/products.ts)
 *   - searchProducts     → `search_products`      { query_text, lang_code }
 *       (matches storefront SearchPage.tsx)
 *
 * NOTE on the localized `as any` casts: `decrement_stock_safe` and
 * `increment_stock` are NOT present in the generated
 * `Database["public"]["Functions"]` type (only `search_products`, `show_limit`,
 * and `show_trgm` were generated). To keep call sites fully typed and free of
 * casts, the cast is localized to this single file — the wrappers expose typed
 * public signatures while internally casting the client to reach the untyped
 * RPC. `search_products` IS in the generated type, so it needs no cast.
 *
 * This module only defines the wrappers; call-site migration is task 17.5.
 */

/**
 * Atomically decrement product stock via the `decrement_stock_safe` RPC.
 * Mirrors the inline call in routes/orders.ts exactly.
 */
export async function decrementStockSafe(
  c: SupabaseClient<Database>,
  productId: string,
  qty: number,
): Promise<{ error: unknown }> {
  // decrement_stock_safe is absent from the generated Functions type; cast
  // localized here so call sites remain typed (see module note).
  const { error } = await (c as any).rpc("decrement_stock_safe", {
    p_product_id: productId,
    p_qty: qty,
  });
  return { error };
}

/**
 * Atomically decrement stock for a multi-line order via the `decrement_order_stock` RPC (C1).
 * Locks variants in ascending variant_id order and validates available stock against active reservations.
 */
export async function decrementOrderStock(
  c: SupabaseClient<Database>,
  orderId: string,
  lines: { variant_id: string; quantity: number }[],
  actorId?: string,
): Promise<{ error: unknown }> {
  const { error } = await (c as any).rpc("decrement_order_stock", {
    p_order_id: orderId,
    p_lines: lines,
    p_actor_id: actorId ?? null,
  });
  return { error };
}

/**
 * Atomically increment product stock via the `increment_stock` RPC.
 * Mirrors the inline call in routes/admin.ts exactly.
 */
export async function incrementStock(
  c: SupabaseClient<Database>,
  productId: string,
  qty: number,
  referenceId?: string,
): Promise<{ error: unknown }> {
  // increment_stock is absent from the generated Functions type; cast
  // localized here so call sites remain typed (see module note).
  const { error } = await (c as any).rpc("increment_stock", {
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
  c: SupabaseClient<Database>,
  productId: string,
  targetStock: number,
  actorId?: string,
  reason?: string,
  note?: string,
): Promise<{ data: number | null; error: unknown }> {
  const { data, error } = await (c as any).rpc("set_product_stock_safe", {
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
  c: SupabaseClient<Database>,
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
 * Applies final payment and creates counter_sale movement within a single database transaction.
 */
export async function fulfilReservation(
  c: SupabaseClient<Database>,
  reservationId: string,
  actorId: string,
  finalPayment: number = 0,
): Promise<{ data: unknown; error: unknown }> {
  const { data, error } = await (c as any).rpc("fulfil_reservation", {
    p_reservation_id: reservationId,
    p_actor_id: actorId,
    p_final_payment: finalPayment,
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

export interface RpcErrorLike {
  code?: string;
  message?: string;
}

interface RpcCaller {
  rpc: (
    fn: string,
    params: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: RpcErrorLike | null }>;
}

function callRpc(
  c: SupabaseClient<Database>,
  fn: string,
  params: Record<string, unknown>,
): Promise<{ data: unknown; error: RpcErrorLike | null }> {
  return (c as unknown as RpcCaller).rpc(fn, params);
}

/**
 * Atomically transition an order's status, write order_status_history, and
 * idempotently restock tracked variants on `cancelled` / `refused_at_delivery`.
 */
export async function setOrderStatus(
  c: SupabaseClient<Database>,
  orderId: string,
  status: string,
  actorId: string,
): Promise<{ data: SetOrderStatusResult | null; error: RpcErrorLike | null }> {
  const { data, error } = await callRpc(c, "set_order_status", {
    p_order: orderId,
    p_status: status,
    p_actor: actorId,
  });
  if (error) {
    return { data: null, error };
  }
  const raw = Array.isArray(data) ? data[0] : data;
  if (!raw || typeof raw !== "object") {
    return { data: null, error: { message: "Empty response from set_order_status" } };
  }
  const row = raw as Record<string, unknown>;
  return {
    data: {
      old_status: String(row.old_status),
      new_status: String(row.new_status),
      delivery_fee_azn:
        row.delivery_fee_azn === null || row.delivery_fee_azn === undefined
          ? null
          : Number(row.delivery_fee_azn),
      total_azn: Number(row.total_azn),
      restocked_count: Number(row.restocked_count ?? 0),
    },
    error: null,
  };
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
}

/**
 * Atomically lock the variant row, verify available stock, and insert a reservation.
 */
export async function createReservation(
  c: SupabaseClient<Database>,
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
  c: SupabaseClient<Database>,
  reservationId: string,
  amount: number,
  actorId: string,
): Promise<{ data: Record<string, unknown> | null; error: RpcErrorLike | null }> {
  const { data, error } = await callRpc(c, "record_reservation_payment", {
    p_reservation_id: reservationId,
    p_amount: amount,
    p_actor_id: actorId,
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
  c: SupabaseClient<Database>,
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
