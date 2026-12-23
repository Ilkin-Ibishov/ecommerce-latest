export const STATUS_KEY_MAP: Record<string, string> = {
  pending: "statusPending",
  phone_verified: "statusPhoneVerified",
  preparing: "statusPreparing",
  ready_for_dispatch: "statusReadyForDispatch",
  // Status history written before #493 keeps the old name of ready_for_dispatch.
  courier_assigned: "statusReadyForDispatch",
  delivery_failed: "statusDeliveryFailed",
  shipped: "statusShipped",
  delivered: "statusDelivered",
  refused_at_delivery: "statusRefusedAtDelivery",
  cancelled: "statusCancelled",
};

export const NOTIF_TYPE_KEY_MAP: Record<string, string> = {
  order_confirmed: "notifTypeOrderConfirmed",
  status_changed: "notifTypeStatusChanged",
  delivery_fee_set: "notifTypeDeliveryFeeSet",
  owner_delivery_failed: "notifTypeOwnerDeliveryFailed",
};

export type Notification = {
  id: string;
  type: string;
  channel: string;
  recipient: string;
  status: string;
  sent_at: string | null;
  created_at: string;
  attempts: number;
  error_message: string | null;
  /** #615: a failed message that may still be sent; the server decides. */
  retryable?: boolean;
};

/**
 * The API sends machine codes (delivery_fee_required, fee_closed, ...): show a sentence for the known ones.
 * Order detail codes first, then the S9 order desk codes (reconfirm_required, order_not_editable, ...).
 */
export function makeApiError(t: (key: string) => string) {
  return (code: unknown, fallback: string): string => {
    for (const ns of ["OrderDetail", "OrderDesk"]) {
      const key = `Admin.${ns}.err_${String(code)}`;
      const msg = t(key);
      if (msg !== key) return msg;
    }
    return typeof code === "string" && code ? code : fallback;
  };
}

/**
 * S9: a phone order or order edit refusal as text. A short-stock refusal names every short line, so staff can tell
 * the customer; a paused store says so.
 */
export function deskErrorText(t: (key: string) => string, body: unknown): string {
  const b = (body ?? {}) as { error?: unknown; reason?: unknown; items?: unknown };
  if (b.reason === "store_paused") return t("Admin.OrderDesk.err_store_paused");
  const base = makeApiError(t)(b.error, t("Admin.Common.error"));
  if (b.error !== "insufficient_available_stock" || !Array.isArray(b.items) || b.items.length === 0) return base;
  const lines = (b.items as { title?: unknown; needed?: unknown; available?: unknown }[]).map((i) =>
    t("Admin.OrderDesk.shortLine")
      .replace("{title}", String(i.title ?? ""))
      .replace("{needed}", String(i.needed ?? ""))
      .replace("{available}", String(i.available ?? "")),
  );
  return `${base} ${lines.join("; ")}.`;
}

/**
 * #541 (rbac-v1.md §4.3): the statuses orders.manage may set; any other (pending, cancelled) needs orders.cancel.
 * Same set as SELLER_STATUSES in artifacts/api-server/src/routes/admin/orders.ts (a store test keeps them equal).
 */
export const MANAGE_ORDER_STATUSES: readonly string[] = [
  "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivered", "refused_at_delivery",
];
