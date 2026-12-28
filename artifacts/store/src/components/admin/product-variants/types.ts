import type { useI18n } from "@/lib/i18n/context";

export type Translate = ReturnType<typeof useI18n>["t"];

export interface VariantOptionBadge {
  option_type_id: string;
  option_type_name: string;
  option_value_id: string;
  value: string;
}

export interface VariantItem {
  id: string;
  sku: string | null;
  barcode: string | null;
  price: number;
  on_hand: number;
  unit_of_measure: string;
  track_stock?: boolean;
  low_stock_threshold?: number | null;
  cost_price?: number | null;
  cost_is_free?: boolean;
  is_default: boolean;
  sort_order: number;
  archived_at?: string | null;
  options?: VariantOptionBadge[];
}

export interface DefaultVariantCallbacks {
  onDefaultVariantBarcodeChange?: (barcode: string) => void;
  onDefaultVariantChange?: (v: { barcode: string; price: number; sku: string | null }) => void;
}

/** Refetches the list; `notify` tells the parent that variants changed. */
export type RefetchVariants = (cancelled?: { current: boolean }, notify?: boolean) => Promise<void>;
