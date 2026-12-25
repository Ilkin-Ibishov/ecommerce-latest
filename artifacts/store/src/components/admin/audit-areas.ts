import type { MessageKey } from "@/lib/i18n/messages";
import { KNOWN_AUDIT_ACTIONS } from "@/components/admin/audit-action-labels";

/**
 * #654: the area of the shop each "Kim nə etdi" action belongs to, for the Sahə filter and the grouped action list.
 * Rules run in order; the first that matches wins, so the money rules come before the till and order rules.
 */
export const AUDIT_AREAS = ["money", "counter", "stock", "orders", "team", "storefront", "settings", "other"] as const;
export type AuditArea = (typeof AUDIT_AREAS)[number];

export const AREA_LABEL_KEYS: Record<AuditArea, MessageKey> = {
  money: "Admin.Audit.areas.money",
  counter: "Admin.Audit.areas.counter",
  stock: "Admin.Audit.areas.stock",
  orders: "Admin.Audit.areas.orders",
  team: "Admin.Audit.areas.team",
  storefront: "Admin.Audit.areas.storefront",
  settings: "Admin.Audit.areas.settings",
  other: "Admin.Audit.areas.other",
};

const RULES: Array<[RegExp, AuditArea]> = [
  [/cash|bank|expense|payout|counter_debt|courier_debt|courier_owed|courier_handover|deposit_refund|payment_recorded|order_transfer/, "money"],
  [/counter|void_counter_sale|withdraw_counter_sale/, "counter"],
  [/^reorder_/, "storefront"],
  [/stock|goods_receipt|stocktake|supplier|variant|gift_box|assembly|bundle|courier_units/, "stock"],
  [/order|courier|carrier|deliver|packing|reservation|customer_return|self_delivery|manual_order/, "orders"],
  [/store_role|team|user_role|invite|auth_denied|password/, "team"],
  [/product|categor|brand|banner|page|comment|coupon/, "storefront"],
  [/settings|whatsapp|notification|domain|plan|support_session/, "settings"],
];

export function auditArea(action: string): AuditArea {
  for (const [re, area] of RULES) if (re.test(action)) return area;
  return "other";
}

/** The known actions of one area (all areas when `area` is empty). */
export function actionsInArea(area: string): string[] {
  return KNOWN_AUDIT_ACTIONS.filter((a) => !area || auditArea(a) === area);
}

export function isAuditArea(v: string): v is AuditArea {
  return (AUDIT_AREAS as readonly string[]).includes(v);
}
