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
}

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
}

export type Outcome = { kind: "posted" | "needs_owner" | "error"; text: string; saleId?: string };

export const optionLabel = (options: LookupItem["options"]) =>
  options.map((o) => o.value).filter(Boolean).join(" · ");
