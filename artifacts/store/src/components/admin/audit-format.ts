import type { MessageKey } from "@/lib/i18n/messages";
import type { Tone } from "@/lib/design/tones";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { permissionLabel } from "@/lib/team/team-labels";

/**
 * #655: plain words for a "Kim nə etdi" line. Field names and known values (order statuses, stock reasons, write-off
 * reasons, payment sources, permissions, yes/no) are translated; an unknown key or value falls back to itself, so a
 * new writer never breaks the page.
 */
type T = (key: MessageKey) => string;

const FIELD_LABEL_KEYS: Record<string, MessageKey> = {
  price: "Admin.Audit.fields.price",
  original_price: "Admin.Audit.fields.original_price",
  is_on_sale: "Admin.Audit.fields.is_on_sale",
  stock: "Admin.Audit.fields.stock",
  reason: "Admin.Audit.fields.reason",
  write_off_reason: "Admin.Audit.fields.write_off_reason",
  note: "Admin.Audit.fields.note",
  sku: "Admin.Audit.fields.sku",
  slug: "Admin.Audit.fields.slug",
  brand: "Admin.Audit.fields.brand",
  is_featured: "Admin.Audit.fields.is_featured",
  is_deal_of_day: "Admin.Audit.fields.is_deal_of_day",
  sort_order: "Admin.Audit.fields.sort_order",
  categories: "Admin.Audit.fields.categories",
  images: "Admin.Audit.fields.images",
  specs: "Admin.Audit.fields.specs",
  title: "Admin.Audit.fields.title",
  description: "Admin.Audit.fields.description",
  barcode: "Admin.Audit.fields.barcode",
  unit_of_measure: "Admin.Audit.fields.unit_of_measure",
  track_stock: "Admin.Audit.fields.track_stock",
  low_stock_threshold: "Admin.Audit.fields.low_stock_threshold",
  is_default: "Admin.Audit.fields.is_default",
  cost_price: "Admin.Audit.fields.cost_price",
  cost_note: "Admin.Audit.fields.note",
  status: "Admin.Audit.fields.status",
  fee: "Admin.Audit.fields.fee",
  total: "Admin.Audit.fields.total",
  role: "Admin.Audit.fields.role",
  role_name: "Admin.Audit.fields.role",
  name: "Admin.Audit.fields.name",
  courier_name: "Admin.Audit.fields.courier",
  carrier_name: "Admin.Audit.fields.courier",
  cashier_name: "Admin.Audit.fields.cashier",
  from_name: "Admin.Audit.fields.from",
  to_name: "Admin.Audit.fields.to",
  cancel_reason: "Admin.Audit.fields.cancel_reason",
  amount: "Admin.Audit.fields.amount",
  category: "Admin.Audit.fields.category",
  paid_from: "Admin.Audit.fields.paid_from",
  value: "Admin.Audit.fields.value",
  code: "Admin.Audit.fields.code",
  receipt_number: "Admin.Audit.fields.receipt_number",
  permissions: "Admin.Audit.fields.permissions",
  added: "Admin.Audit.fields.added",
  removed: "Admin.Audit.fields.removed",
  hostname: "Admin.Audit.fields.hostname",
  interval: "Admin.Audit.fields.interval",
  plan: "Admin.Audit.fields.plan",
  sale_discount: "Admin.Audit.fields.sale_discount",
  line_discount: "Admin.Audit.fields.line_discount",
  below_list: "Admin.Audit.fields.below_list",
  discounted_lines: "Admin.Audit.fields.discounted_lines",
  list_total: "Admin.Audit.fields.list_total",
  by: "Admin.Audit.fields.by",
  expires_at: "Admin.Audit.fields.expires_at",
  end_reason: "Admin.Audit.fields.end_reason",
  delivery_address: "Admin.Audit.fields.delivery_address",
  building: "Admin.Audit.fields.building",
  entrance: "Admin.Audit.fields.entrance",
  floor: "Admin.Audit.fields.floor",
  apartment: "Admin.Audit.fields.apartment",
  landmark: "Admin.Audit.fields.landmark",
  lat: "Admin.Audit.fields.lat",
  lng: "Admin.Audit.fields.lng",
  address_source: "Admin.Audit.fields.address_source",
  promised_from: "Admin.Audit.fields.promised_from",
  promised_to: "Admin.Audit.fields.promised_to",
  delivery_slot_start: "Admin.Audit.fields.delivery_slot_start",
  delivery_slot_end: "Admin.Audit.fields.delivery_slot_end",
  delivery_time_choice: "Admin.Audit.fields.delivery_time_choice",
  approved: "Admin.Audit.fields.approved",
  outcome: "Admin.Audit.fields.outcome",
  confirmed: "Admin.Audit.fields.confirmed",
  quantity: "Admin.Audit.fields.quantity",
  previous_quantity: "Admin.Audit.fields.previous_quantity",
  counted_quantity: "Admin.Audit.fields.counted_quantity",
  unit_cost: "Admin.Audit.fields.unit_cost",
  additional_costs: "Admin.Audit.fields.additional_costs",
  posting_date: "Admin.Audit.fields.posting_date",
  reference_note: "Admin.Audit.fields.reference_note",
  refund_total: "Admin.Audit.fields.refund_total",
  cash_amount: "Admin.Audit.fields.cash_amount",
  orders: "Admin.Audit.fields.orders",
  spent_on: "Admin.Audit.fields.spent_on",
  published: "Admin.Audit.fields.published",
  active: "Admin.Audit.fields.active",
  is_active: "Admin.Audit.fields.active",
};

const STOCK_REASON_KEYS: Record<string, MessageKey> = {
  manual_adjustment: "Admin.StockReasons.manual_adjustment",
  damage_write_off: "Admin.StockReasons.damage_write_off",
  stocktake_correction: "Admin.StockReasons.stocktake_correction",
};

const WRITE_OFF_KEYS: Record<string, MessageKey> = {
  damaged: "Admin.WriteOffReasons.damaged",
  lost: "Admin.WriteOffReasons.lost",
  expired: "Admin.WriteOffReasons.expired",
  sample_gift: "Admin.WriteOffReasons.sample_gift",
  personal_use: "Admin.WriteOffReasons.personal_use",
  decor: "Admin.WriteOffReasons.decor",
  other: "Admin.WriteOffReasons.other",
};

/** Plain words for the few coded values of the #653 lines and the call log. */
const CODED_VALUE_KEYS: Record<string, Record<string, MessageKey>> = {
  by: { satio_support: "Admin.Audit.values.satio_support", owner: "Admin.Audit.values.owner", staff: "Admin.Audit.values.staff" },
  end_reason: { manual: "Admin.Audit.values.manual", expired: "Admin.Audit.values.expired" },
  interval: { monthly: "Admin.Audit.values.month", yearly: "Admin.Audit.values.year" },
  outcome: { answered: "Admin.Audit.values.answered", no_answer: "Admin.Audit.values.no_answer" },
};

/** #658: a product's sale status, in the words the products list uses. Order statuses never use these values. */
const PRODUCT_STATUS_KEYS: Record<string, MessageKey> = {
  active: "Admin.Products.status.filterActive",
  hidden: "Admin.Products.status.hiddenPill",
  archived: "Admin.Products.status.archivedPill",
};

const PAID_FROM_KEYS: Record<string, MessageKey> = {
  cash: "Admin.Audit.values.cash",
  bank: "Admin.Audit.values.bank",
};

/** "Ad (ru)" for "title.ru"; the key itself, with spaces, when it is not known. */
export function auditFieldLabel(t: T, key: string): string {
  const [base, lang] = key.split(".");
  const known = FIELD_LABEL_KEYS[base!];
  const label = known ? t(known) : key.replace(/_/g, " ");
  return known && lang ? `${label} (${lang})` : label;
}

export function auditValue(t: T, key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return t(value ? "Admin.Audit.values.yes" : "Admin.Audit.values.no");
  if (Array.isArray(value)) return value.length === 0 ? "—" : value.map((v) => auditValue(t, key, v)).join(", ");
  if (typeof value === "object") return t("Admin.Audit.values.changed");
  const s = String(value);
  if (key === "status" && ORDER_STATUS_KEYS[s]) return t(ORDER_STATUS_KEYS[s] as MessageKey);
  if (key === "status" && PRODUCT_STATUS_KEYS[s]) return t(PRODUCT_STATUS_KEYS[s]);
  if (key === "reason" && STOCK_REASON_KEYS[s]) return t(STOCK_REASON_KEYS[s]);
  if (key === "write_off_reason" && WRITE_OFF_KEYS[s]) return t(WRITE_OFF_KEYS[s]);
  if (key === "paid_from" && PAID_FROM_KEYS[s]) return t(PAID_FROM_KEYS[s]);
  const coded = CODED_VALUE_KEYS[key]?.[s];
  if (coded) return t(coded);
  if (/^[a-z]+\.[a-z_]+$/.test(s)) return permissionLabel(t, s);
  return s;
}

/** Red for what removes, voids, takes money out or was refused; neutral for the rest (#655). */
const RISK = /^(delete_|bulk_delete_|void_|reverse_|cancel_|reject_|write_off_|waive_)|take_out|transfer_out|deposit_refund|record_expense|auth_denied|remove_whatsapp/;

export function auditTone(action: string): Tone {
  return RISK.test(action) ? "danger" : "neutral";
}
