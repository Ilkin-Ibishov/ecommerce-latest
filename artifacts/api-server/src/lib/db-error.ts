import type { Request, Response } from "express";
import { reportRequestError } from "./observability";

export interface DbErrorOptions {
  fkMessage?: string;
  logMessage?: string;
}

export interface MappedDbError {
  status: number;
  body: { error: string; code?: string; reason?: string };
  isInternal: boolean;
}

const ST_ERROR_MAP: Record<string, { status: number; error: string }> = {
  ST001: { status: 409, error: "insufficient_stock" },
  ST002: { status: 400, error: "variant_not_found" },
  ST003: { status: 409, error: "invalid_status" },
  ST004: { status: 400, error: "empty_lines" },
  ST005: { status: 400, error: "missing_cost" },
  ST006: { status: 409, error: "invalid_status" },
  ST007: { status: 400, error: "actor_required" },
  ST008: { status: 409, error: "insufficient_stock" },
  ST009: { status: 409, error: "unresolved_conflicts" },
  ST010: { status: 400, error: "invalid_posting_date" },
  ST011: { status: 409, error: "stale_resolution" },
  ST012: { status: 409, error: "missing_snapshot" },
  ST013: { status: 409, error: "invalid_resolution" },
  ST014: { status: 409, error: "insufficient_available_stock" },
  ST015: { status: 400, error: "payment_shortfall" },
  ST016: { status: 404, error: "not_found" },
  ST017: { status: 409, error: "reservation_not_active" },
  ST018: { status: 400, error: "invalid_input" },
  ST019: { status: 409, error: "price_balance_conflict" },
  ST020: { status: 409, error: "idempotency_conflict" },
  ST022: { status: 409, error: "already_voided" },
  ST023: { status: 400, error: "line_total_mismatch" },
  ST024: { status: 400, error: "empty_lines" },
  ST025: { status: 409, error: "invalid_status" },
  ST026: { status: 400, error: "void_reason_required" },
  ST027: { status: 409, error: "payment_total_mismatch" },
  ST030: { status: 400, error: "non_tracked_variant" },
  ST031: { status: 409, error: "immutable_stock_record" },
  ST032: { status: 409, error: "immutable_stock_record" },
  ST033: { status: 409, error: "immutable_stock_record" },
  ST034: { status: 409, error: "immutable_stock_record" },
  ST040: { status: 409, error: "last_admin" },
  ST041: { status: 404, error: "not_found" },
  ST042: { status: 409, error: "isolation_conflict" },
  ST050: { status: 404, error: "not_found" },
  ST051: { status: 409, error: "fee_closed" },
  ST052: { status: 409, error: "invalid_status_transition" },
  ST053: { status: 409, error: "delivery_fee_required" },
  ST054: { status: 400, error: "actor_required" },
  ST060: { status: 400, error: "cost_required" },
  ST061: { status: 400, error: "cost_free_tick_required" },
  ST062: { status: 409, error: "cost_immutable" },
  ST063: { status: 409, error: "receipt_goods_moved_out" },
  // S4 WP1: orders and courier units.
  ST070: { status: 409, error: "short_on_hand" },
  ST071: { status: 400, error: "invalid_refused_lines" },
  ST072: { status: 409, error: "courier_units_exceeded" },
  ST073: { status: 400, error: "waive_note_required" },
  ST074: { status: 409, error: "nothing_to_waive" },
  ST075: { status: 409, error: "immutable_stock_record" },
  ST076: { status: 403, error: "owner_only" },
  // S4 WP2: the till correction, the void day and the hold pick-up.
  ST077: { status: 409, error: "till_correction_invalid" },
  ST078: { status: 409, error: "till_correction_reserved" },
  ST079: { status: 409, error: "void_day_closed" },
  ST080: { status: 409, error: "order_hold_not_fulfillable" },
  // S4 WP3: the count takes the time it is posted; a full count needs the owner's confirm of its uncounted list.
  ST081: { status: 400, error: "posting_date_not_allowed" },
  ST082: { status: 409, error: "uncounted_not_confirmed" },
  // S6 till payments: a seller's raise, payment legs, till customers and debt entries.
  ST083: { status: 409, error: "price_raise_not_allowed" },
  ST084: { status: 400, error: "invalid_payments" },
  ST085: { status: 400, error: "customer_required" },
  ST086: { status: 409, error: "invalid_debt_amount" },
  ST087: { status: 409, error: "void_would_overpay_debt" },
  ST088: { status: 409, error: "debt_entries_append_only" },
  ST089: { status: 403, error: "debt_entry_not_allowed" },
  ST090: { status: 400, error: "write_off_reason_required" },
  ST091: { status: 409, error: "debt_turned_off" },
  ST092: { status: 409, error: "debt_entry_not_reversible" },
  ST093: { status: 403, error: "zero_sale_not_allowed" },
  ST094: { status: 409, error: "zero_sale_disabled" },
  ST095: { status: 400, error: "zero_sale_note_required" },
  // A till line's own discount.
  ST096: { status: 400, error: "invalid_line_discount" },
  ST097: { status: 409, error: "box_no_line_discount" },
  // S13 gift boxes.
  ST130: { status: 400, error: "invalid_gift_box" },
  ST131: { status: 409, error: "gift_box_parts_locked" },
  ST132: { status: 409, error: "parts_short" },
  ST133: { status: 409, error: "more_than_batch_holds" },
  ST134: { status: 409, error: "batch_not_open" },
  ST135: { status: 409, error: "more_than_free_boxes" },
  ST136: { status: 409, error: "box_out_of_stock" },
  ST137: { status: 403, error: "box_below_price" },
  ST138: { status: 409, error: "assembly_hold_locked" },
  ST139: { status: 403, error: "role_not_allowed" },
  // #578 the till's favourites.
  ST098: { status: 409, error: "favorites_full" },
  // S7 till close, cash movements and courier hand-overs.
  ST120: { status: 403, error: "cash_role_not_allowed" },
  ST121: { status: 409, error: "cash_box_state" },
  ST122: { status: 400, error: "invalid_cash_count" },
  ST123: { status: 409, error: "cash_count_required" },
  ST124: { status: 400, error: "reason_required" },
  ST125: { status: 400, error: "invalid_kept_amount" },
  ST126: { status: 400, error: "invalid_taken_by" },
  ST127: { status: 409, error: "cash_close_not_approvable" },
  ST128: { status: 409, error: "cash_period_closed" },
  ST129: { status: 400, error: "invalid_cash_movement" },
  ST140: { status: 409, error: "cash_movement_not_reversible" },
  ST141: { status: 409, error: "invalid_courier_handover" },
  ST142: { status: 409, error: "courier_handover_not_changeable" },
  ST143: { status: 400, error: "invalid_courier_write_off" },
  ST144: { status: 409, error: "immutable_cash_record" },
  ST145: { status: 409, error: "courier_debt_over_limit" },
  ST146: { status: 409, error: "invalid_pickup_handover" },
  ST147: { status: 409, error: "pickup_payment_required" },
  ST152: { status: 403, error: "plan_limit_reached" },
  // #658 product status: archived and hidden products, and what an archive refuses.
  ST215: { status: 409, error: "product_archived" },
  ST216: { status: 409, error: "product_not_sold_online" },
  ST217: { status: 409, error: "product_in_gift_box" },
  ST218: { status: 409, error: "gift_box_batch_open" },
  // #754 Phase 4: variant lifecycle and image-variant ownership guards.
  ST219: { status: 409, error: "variant_is_default" },
  ST220: { status: 409, error: "variant_has_active_reservations" },
  ST221: { status: 409, error: "variant_archived" },
  ST222: { status: 409, error: "variant_archived" },
  ST223: { status: 409, error: "image_variant_product_mismatch" },
  // S11 customer returns.
  ST160: { status: 400, error: "invalid_input" },
  ST161: { status: 409, error: "immutable_record" },
  ST162: { status: 403, error: "role_not_allowed" },
  ST163: { status: 409, error: "return_not_waiting" },
  ST164: { status: 409, error: "not_returnable" },
  ST165: { status: 409, error: "return_window_closed" },
  ST166: { status: 409, error: "return_quantity_exceeded" },
  ST167: { status: 409, error: "box_parts_changed" },
  ST168: { status: 409, error: "transfer_back_exceeded" },
  ST169: { status: 409, error: "sale_has_return" },
  // S8 money page: expenses, bank and profit.
  ST170: { status: 403, error: "money_role_not_allowed" },
  ST171: { status: 400, error: "invalid_expense" },
  ST172: { status: 409, error: "money_record_not_reversible" },
  ST173: { status: 409, error: "bank_state" },
  ST174: { status: 400, error: "invalid_bank_movement" },
  ST175: { status: 409, error: "invalid_bank_payout" },
  ST176: { status: 400, error: "invalid_bank_check" },
  ST177: { status: 400, error: "invalid_commission_rate" },
  ST178: { status: 400, error: "invalid_period" },
  ST179: { status: 409, error: "immutable_money_record" },
  // #349 exchange without approval.
  ST180: { status: 400, error: "not_till_return" },
  ST181: { status: 409, error: "exchange_sale_not_allowed" },
  ST182: { status: 409, error: "exchange_money_out" },
  // S9 manual orders, calls, transfers and edits.
  OR001: { status: 409, error: "order_not_editable" },
  OR002: { status: 409, error: "legacy_order_lines" },
  OR003: { status: 409, error: "order_finished" },
  OR004: { status: 409, error: "confirm_not_allowed" },
  OR005: { status: 409, error: "transfer_not_allowed" },
  OR006: { status: 409, error: "transfer_above_total" },
  OR007: { status: 409, error: "already_voided" },
  OR008: { status: 409, error: "reconfirm_required" },
  OR009: { status: 409, error: "immutable_record" },
  OR012: { status: 404, error: "not_found" },
  OR013: { status: 409, error: "order_changed" },
  OR014: { status: 429, error: "too_many_pending_orders" },
  // #504: after dispatch only the owner changes the address, and gives a reason.
  OR015: { status: 403, error: "address_change_owner_only" },
  OR016: { status: 400, error: "reason_required" },
  // #499: a change of lines at packing needs a reason, and stops once the goods went out with a courier.
  OR017: { status: 400, error: "packing_reason_required" },
  OR018: { status: 409, error: "packing_edit_after_trip" },
  OR019: { status: 403, error: "packing_edit_owner_only" },
  // #508: the day or hours chosen for an order.
  OR020: { status: 400, error: "delivery_date_too_far" },
  OR021: { status: 409, error: "delivery_date_unavailable" },
  OR022: { status: 409, error: "delivery_slot_full" },
  // #614: agreed delivery or pickup window set by staff.
  OR023: { status: 409, error: "delivery_window_closed" },
  OR024: { status: 400, error: "invalid_delivery_window" },
  // S10 delivery methods, the order's delivery and couriers.
  DL001: { status: 400, error: "unknown_city" },
  DL002: { status: 400, error: "delivery_method_unavailable" },
  DL003: { status: 400, error: "delivery_method_unavailable" },
  DL004: { status: 409, error: "total_changed" },
  DL005: { status: 409, error: "no_delivery_method" },
  DL010: { status: 409, error: "fee_from_delivery_method" },
  DL020: { status: 400, error: "not_a_courier" },
  DL021: { status: 409, error: "pickup_no_courier" },
  DL022: { status: 409, error: "courier_not_allowed_now" },
  DL023: { status: 409, error: "courier_required" },
  DL024: { status: 409, error: "carrier_name_required" },
  DL025: { status: 409, error: "tracking_required" },
  DL026: { status: 409, error: "carried_by_service" },
  DL027: { status: 409, error: "self_delivery_off" },
  DL028: { status: 409, error: "not_self_delivery" },
  DL029: { status: 409, error: "service_unpaid" },
  DL030: { status: 403, error: "not_your_delivery" },
  DL031: { status: 409, error: "not_service_order" },
  // #496 failed delivery attempts.
  DL032: { status: 409, error: "use_attempt_actions" },
  DL033: { status: 403, error: "owner_only_after_attempts" },
  DL034: { status: 409, error: "wrong_step" },
  DL035: { status: 400, error: "invalid_attempt" },
  DL036: { status: 400, error: "next_date_out_of_range" },
  DL037: { status: 403, error: "forbidden" },
  DL038: { status: 409, error: "transfer_locked_by_cancel" },
  // #497 cancel on the way.
  DL039: { status: 400, error: "cancel_reason_required" },
  DL044: { status: 403, error: "owner_only" },
  DL045: { status: 409, error: "legacy_cancel_on_the_way" },
  // #498 moving a courier's orders.
  DL046: { status: 409, error: "not_movable" },
  DL047: { status: 400, error: "reassign_reason_required" },
  DL040: { status: 400, error: "invalid_delivery_method" },
  DL041: { status: 409, error: "delivery_methods_exist" },
  DL042: { status: 404, error: "not_found" },
  DL043: { status: 409, error: "delivery_method_kind_locked" },
  // #501 the customer's address book.
  CA001: { status: 409, error: "address_limit" },
  CA002: { status: 404, error: "not_found" },
  CA003: { status: 409, error: "gift_address_not_default" },
  // #537 roles and permissions (docs/design-notes/rbac-v1.md §13.4).
  RB001: { status: 403, error: "missing_permission" },
  RB002: { status: 403, error: "owner_only" },
  RB010: { status: 409, error: "role_limit_reached" },
  RB011: { status: 409, error: "role_name_taken" },
  RB012: { status: 422, error: "unknown_permission" },
  RB013: { status: 422, error: "invalid_permission_set" },
  RB014: { status: 409, error: "role_is_default" },
  RB015: { status: 409, error: "role_in_use" },
  RB016: { status: 400, error: "invalid_source" },
  RB017: { status: 404, error: "not_found" },
  RB020: { status: 409, error: "target_not_staff" },
  RB021: { status: 422, error: "invalid_role" },
  RB022: { status: 403, error: "cannot_change_own_role" },
  RB023: { status: 403, error: "target_stronger_than_actor" },
  RB024: { status: 403, error: "cannot_assign_stronger_role" },
  RB025: { status: 403, error: "target_manages_employees" },
  RB030: { status: 409, error: "courier_has_open_work" },
  RB031: { status: 409, error: "till_open" },
};

function extractCode(err: unknown): { code?: string; message?: string } {
  if (!err || typeof err !== "object") return {};
  const rec = err as { code?: unknown; message?: unknown };
  return {
    code: typeof rec.code === "string" ? rec.code : undefined,
    message: typeof rec.message === "string" ? rec.message : undefined,
  };
}

export function mapDbError(err: unknown, opts?: DbErrorOptions): MappedDbError {
  const { code, message } = extractCode(err);

  if (code === "PGRST116") {
    return { status: 404, body: { error: "not_found" }, isInternal: false };
  }
  // The schema's only exclusion constraint: product_variants_option_signature_excl (#785).
  if (code === "23P01") {
    return {
      status: 409,
      body: { error: "Another variant already uses this option combination.", code: "variant_option_combo_exists" },
      isInternal: false,
    };
  }
  if (code === "23505") {
    return { status: 409, body: { error: "conflict" }, isInternal: false };
  }
  if (code === "23503") {
    return { status: 409, body: { error: opts?.fkMessage ?? "conflict" }, isInternal: false };
  }
  if (code === "22P02" || code === "23514" || code === "23502" || code === "22023") {
    return { status: 400, body: { error: "invalid_input" }, isInternal: false };
  }

  const stCode =
    code && ST_ERROR_MAP[code]
      ? code
      : message
        ? /\b((?:ST|OR|DL|CA|RB)\d{3})\b/.exec(message)?.[1]
        : undefined;

  if (stCode && ST_ERROR_MAP[stCode]) {
    const entry = ST_ERROR_MAP[stCode];
    // ST152 is the database's own plan-limit refusal; it carries the same reason as the API's limit check.
    return {
      status: entry.status,
      body: stCode === "ST152" ? { error: entry.error, code: stCode, reason: "plan_limit" } : { error: entry.error, code: stCode },
      isInternal: false,
    };
  }

  return { status: 500, body: { error: "Internal server error" }, isInternal: true };
}

/** Log an unexpected failure and answer a generic 500 (never leaks detail to the client). */
export function sendInternalError(
  req: Request,
  res: Response,
  ctx: Record<string, unknown>,
  logMessage: string,
): void {
  (req as { log?: { error?: (obj: unknown, msg: string) => void } } | undefined)?.log?.error?.(ctx, logMessage);
  if (req) {
    reportRequestError(req, ctx.err ?? ctx.error ?? new Error(logMessage), logMessage);
  }
  res.status(500).json({ error: "Internal server error" });
}

export function extractDbErrorCode(err: unknown): string | undefined {
  const { code, message } = extractCode(err);
  if (code) return code;
  if (message) return /\b((?:ST|OR|DL|CA|RB)\d{3})\b/.exec(message)?.[1];
  return undefined;
}

export function isStErrorCode(err: unknown, targetCode: string): boolean {
  const { code, message } = extractCode(err);
  return code === targetCode || Boolean(message && message.includes(targetCode));
}

export async function callAdminRpc(
  admin: { rpc: (...args: never[]) => unknown },
  fn: string,
  params: Record<string, unknown>,
): Promise<{ data: unknown; error: unknown }> {
  const result: unknown = await Reflect.apply(admin.rpc, admin, [fn, params]);
  if (typeof result !== "object" || result === null) {
    return { data: null, error: new Error(`Unexpected RPC response from ${fn}`) };
  }
  const rec = result as { data?: unknown; error?: unknown };
  return {
    data: rec.data ?? null,
    error: rec.error ?? null,
  };
}

export function sendDbError(
  req: Request,
  res: Response,
  err: unknown,
  opts?: DbErrorOptions,
): void {
  const mapped = mapDbError(err, opts);
  if (mapped.isInternal) {
    const logMessage = opts?.logMessage ?? "Database operation failed";
    (req as { log?: { error?: (obj: unknown, msg: string) => void } } | undefined)?.log?.error?.(
      { err },
      logMessage,
    );
    if (req) {
      reportRequestError(req, err, logMessage);
    }
  }
  res.status(mapped.status).json(mapped.body);
}
