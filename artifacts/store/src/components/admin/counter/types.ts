import type { LineDiscount } from "@workspace/counter-pricing";

// Shapes returned by /admin/counter/* (routes/admin/counter-lookup.ts) and the cart the
// counter screen keeps until Complete (M3a design note §1).

export interface LookupItem {
  variant_id: string;
  sku: string | null;
  title: string;
  image: string | null;
  options: { name: string; value: string }[];
  price: number;
  on_hand: number;
  available: number | null;
  reserved_quantity: number; // units held by active reservations (S4 AC 13)
  pack_quantity: number;
  reservations: { reservation_number: string; customer_name: string; quantity: number }[];
  box_parts?: BoxPartLine[] | null; // S13: a gift box lists its parts at the till
  installment_max_months?: number | null; // #407 PR 4: resolved limit (0 = never, null = none)
}

export interface BoxPartLine { title: string; quantity: number }

export interface CounterBundle {
  id: string;
  name: string;
  bundle_price: number | null;
  available?: number | null;
  lines: { variant_id: string; quantity: number; title: string; price: number; on_hand: number; track_stock?: boolean; available?: number | null }[];
}

export interface CartLine {
  key: string;
  variant_id: string;
  title: string;
  options: string;
  quantity: number;
  unit_price: number; // what is charged; the seller may change it (not on bundle lines)
  list_price: number; // the catalogue price, kept to show the difference
  on_hand: number;
  available: number | null;
  reserved_quantity: number;
  reservations: LookupItem["reservations"];
  bundle_id: string | null;
  counted_quantity?: number | null; // the seller's "there are N" on a short line (S4 AC 11)
  box_parts?: BoxPartLine[] | null; // S13: shown under a gift box line
  discount?: LineDiscount | null; // the line's own discount, before the sale discount (rules §5)
  installment_max_months?: number | null; // #407 PR 4: resolved limit (0 = never, null = none)
}

// withdrawable: a seller's sale held for the owner's approval, which the seller may take back (S6 AC 12).
export type Outcome = { kind: "posted" | "needs_owner" | "error"; text: string; saleId?: string; withdrawable?: boolean };

export const optionLabel = (options: LookupItem["options"]) =>
  options.map((o) => o.value).filter(Boolean).join(" · ");

// Why a sale waits for the owner: reason code to till text. on_hand is the sale's own reason (stock ran short);
// the others are the seller's limits (S6 AC 8-13).
export const APPROVAL_REASON_KEYS: Record<string, string> = {
  on_hand: "Admin.Counter.reasonOnHand",
  discount_limit: "Admin.Counter.reasonDiscountLimit",
  below_cost: "Admin.Counter.reasonBelowCost",
  debt_limit: "Admin.Counter.reasonDebtLimit",
  debt_overdue: "Admin.Counter.reasonDebtOverdue",
  debt_cap: "Admin.Counter.reasonDebtCap",
};
