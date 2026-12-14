export const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-500/20 text-yellow-400",
  phone_verified: "bg-blue-500/20 text-blue-400",
  courier_assigned: "bg-purple-500/20 text-purple-400",
  shipped: "bg-indigo-500/20 text-indigo-400",
  delivered: "bg-green-500/20 text-green-400",
  refused_at_delivery: "bg-red-500/20 text-red-400",
  cancelled: "bg-gray-500/20 text-gray-400",
};

export const STATUS_KEY_MAP: Record<string, string> = {
  pending: "statusPending",
  phone_verified: "statusPhoneVerified",
  courier_assigned: "statusCourierAssigned",
  shipped: "statusShipped",
  delivered: "statusDelivered",
  refused_at_delivery: "statusRefusedAtDelivery",
  cancelled: "statusCancelled",
};

export const NOTIF_STATUS_COLORS: Record<string, string> = {
  sent: "bg-green-500/20 text-green-400",
  pending: "bg-yellow-500/20 text-yellow-400",
  retrying: "bg-orange-500/20 text-orange-400",
  failed: "bg-red-500/20 text-red-400",
};

export const NOTIF_TYPE_KEY_MAP: Record<string, string> = {
  order_confirmed: "notifTypeOrderConfirmed",
  status_changed: "notifTypeStatusChanged",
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
