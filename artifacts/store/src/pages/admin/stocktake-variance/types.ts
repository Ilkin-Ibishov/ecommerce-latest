interface VarianceContributingLine {
  id: string;
  stocktake_id: string;
  variant_id: string;
  counter_id: string;
  counter_name: string | null;
  counted_quantity: number;
  location_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface VarianceItemResponse {
  variant_id: string;
  sku: string | null;
  product_title: string;
  product_translations?: Array<{ lang_code: string; title: string }>;
  category_name: string | null;
  scan_count: number;
  resolution_status: string;
  counted_quantity: number;
  snapshot_on_hand: number;
  current_on_hand: number;
  variance_quantity: number;
  unit_cost: number;
  opening_unit_cost: number | null;
  /** Audit finding 1: the saved opening cost of 0 carries the "pulsuz" tick. */
  opening_cost_is_free?: boolean;
  /** Audit finding 4: the item already has a cost, so the opening count takes none for it. */
  has_cost?: boolean;
  variance_value: number;
  is_unvalued: boolean;
  has_interleaved_movements: boolean;
  interleaved_window?: { start: string; end: string } | null;
  contributing_lines: VarianceContributingLine[];
}

export interface StocktakeVarianceResponse {
  stocktake: {
    id: string;
    stocktake_number: string;
    title: string;
    status: "draft" | "posted" | "cancelled";
    is_opening_count: boolean;
    /** S4: a full count sets every uncounted item with stock to 0 once the owner confirms the list. */
    is_full?: boolean;
    posting_date: string | null;
    notes: string | null;
  };
  items: VarianceItemResponse[];
  summary: {
    shrinkage_value: number;
    unvalued_shrinkage_units: number;
    total_items_counted: number;
    discrepant_items_count: number;
    uncounted_variants_count: number;
    unresolved_conflicts_count: number;
  };
}

export function formatLocalTime(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
