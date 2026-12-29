// S11 returns: the shapes /admin/returns sends and takes, and the words for its refusals.
import { ApiError } from "@/lib/api-client";
import { orderNo } from "@workspace/common";

export type ReturnReason = "change_of_mind" | "faulty" | "damaged";
export type ReturnStatus = "posted" | "needs_owner" | "rejected";
export type RefundMethod = "cash" | "card" | "card_to_card" | "debt" | "write_off";

export const RETURN_REASONS: readonly ReturnReason[] = ["change_of_mind", "faulty", "damaged"];

export interface ReturnRefund { method: RefundMethod; amount: number }

export interface ReturnRow {
  id: string;
  return_number: number;
  source: "counter_sale" | "order";
  sale_id: string | null;
  sale_number: number | null;
  order_id: string | null;
  /** #715: the store's running order number, shown as "#1001". */
  order_number?: number | null;
  status: ReturnStatus;
  refund_total: number;
  fee_refund: number;
  order_method: "cash" | "card_to_card" | null;
  note: string | null;
  created_by: string;
  created_at: string;
  reject_reason: string | null;
  exchange_sale_id?: string | null;
}

export interface ReturnDetailLine {
  id: string;
  line_no: number | null;
  order_item_id: string | null;
  sku: string | null;
  product_title?: string | null;
  variant_title?: string | null;
  quantity: number;
  reason: ReturnReason;
  refund_amount: number;
}

export interface ReturnDetail extends ReturnRow {
  lines: ReturnDetailLine[];
  refunds: ReturnRefund[];
  /** #349: for a waiting till return, what a new sale must take, per way of paying, to settle it as an exchange. */
  exchange_needs?: ReturnRefund[];
}

/** #779: display label for a return line, falling back to product/variant title before SKU or "—". */
export function returnLineTitle(line: {
  product_title?: string | null;
  variant_title?: string | null;
  sku?: string | null;
}): string {
  const title = line.product_title?.trim();
  const variant = line.variant_title?.trim();
  const sku = line.sku?.trim();
  if (title) {
    if (variant && variant !== title) return `${title} · ${variant}`;
    return title;
  }
  if (variant) return variant;
  if (sku) return sku;
  return "—";
}

/** One line of the sale or order a return starts from (customer_return_source). */
export interface SourceLine {
  key: string; // line_no for a till sale, order_item_id for an order
  title: string;
  sku: string | null;
  quantity: number;
  returned: number;
  left: number; // units that can still come back
  amount: number; // what the line was paid
  isBox: boolean;
}

export interface ReturnSource {
  source: "counter_sale" | "order";
  id: string;
  label: string; // "#12" or the order's short id
  status: string;
  soldOn: string | null;
  customer: string | null;
  transferRefundable: number;
  paidByTransfer: number;
  lines: SourceLine[];
  returns: Array<{ id: string; return_number: number; status: ReturnStatus; refund_total: number }>;
}

type Raw = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);

// The source function answers with a different shape for a sale and an order; the form works with one.
export function toSource(raw: Raw): ReturnSource {
  const isSale = raw.source === "counter_sale";
  const lines = (Array.isArray(raw.lines) ? raw.lines : []) as Raw[];
  return {
    source: isSale ? "counter_sale" : "order",
    id: String(isSale ? raw.sale_id : raw.order_id),
    label: isSale ? `#${raw.sale_number}` : orderNo({ id: String(raw.order_id), order_number: raw.order_number as number | null | undefined }),
    status: String(raw.status ?? ""),
    soldOn: (isSale ? raw.sold_on : raw.delivered_on) as string | null,
    customer: (raw.customer_name as string | null) ?? null,
    transferRefundable: num(raw.transfer_refundable),
    paidByTransfer: num(raw.paid_by_transfer),
    lines: lines.map((l) => {
      const quantity = num(l.quantity);
      const returned = num(l.returned);
      // An order line counts only the units the customer kept (a unit the courier brought back never left).
      const base = isSale ? quantity : num(l.delivered);
      return {
        key: String(isSale ? l.line_no : l.order_item_id),
        title: String(l.title ?? l.sku ?? ""),
        sku: (l.sku as string | null) ?? null,
        quantity,
        returned,
        left: Math.max(0, base - returned),
        amount: num(isSale ? l.net_line_total : l.paid_total),
        isBox: l.is_box === true,
      };
    }),
    returns: (Array.isArray(raw.returns) ? raw.returns : []) as ReturnSource["returns"],
  };
}

export interface ReturnDraftLine { quantity: number; reason: ReturnReason }

/** The body POST /admin/returns and /preview take (CustomerReturnRequest). */
export function returnBody(
  src: ReturnSource,
  picked: Record<string, ReturnDraftLine>,
  extra: { method: "cash" | "card_to_card"; transfer: string; note: string },
) {
  const chosen = Object.entries(picked).filter(([, l]) => l.quantity > 0);
  const note = extra.note.trim() || null;
  if (src.source === "counter_sale") {
    return {
      source: "counter_sale" as const, sale_id: src.id, note,
      lines: chosen.map(([key, l]) => ({ line_no: Number(key), quantity: l.quantity, reason: l.reason })),
    };
  }
  const transfer = Number(extra.transfer);
  return {
    source: "order" as const, order_id: src.id, method: extra.method, note,
    ...(extra.transfer.trim() && transfer > 0 ? { transfer_amount: Math.round(transfer * 100) / 100 } : {}),
    lines: chosen.map(([key, l]) => ({ order_item_id: key, quantity: l.quantity, reason: l.reason })),
  };
}

const KNOWN = new Set(["ST016", "ST162", "ST163", "ST164", "ST165", "ST166", "ST167", "ST168", "ST169", "ST180", "ST181", "ST182", "ST020"]);

/** Words for a refusal: each database code has its own sentence; anything else is the general error. */
export function returnError(e: unknown, t: (key: string) => string): string {
  if (e instanceof ApiError) {
    if (e.code && KNOWN.has(e.code)) return t(`Admin.Returns.err_${e.code}`);
    if (e.status === 400) return t("Admin.Returns.err_invalid");
  }
  return t("Admin.Returns.failed");
}

export const REFUND_LABEL: Record<RefundMethod, string> = {
  cash: "Admin.Returns.refundCash",
  card: "Admin.Returns.refundCard",
  card_to_card: "Admin.Returns.refundCardToCard",
  debt: "Admin.Returns.refundDebt",
  write_off: "Admin.Returns.refundWriteOff", // #807: no money, off a written-off debt
};

export const STATUS_LABEL: Record<ReturnStatus, string> = {
  posted: "Admin.Returns.statusPosted",
  needs_owner: "Admin.Returns.statusWaiting",
  rejected: "Admin.Returns.statusRejected",
};
