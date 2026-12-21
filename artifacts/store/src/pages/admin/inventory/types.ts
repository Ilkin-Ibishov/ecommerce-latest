export type Filter = "all" | "out_of_stock" | "low_stock" | "healthy" | "deficit" | "not_selling";
export type SortKey = "name" | "price" | "stock" | "reserved" | "available" | "value";
export type SortDir = "asc" | "desc";

export interface DeadStockVariant {
  variant_id: string;
  product_id: string;
  product_title: string;
  variant_sku: string;
  on_hand: number;
  days_since_last_sale: number | null;
  days_since_first_receipt: number | null;
  unit_cost?: number;
  capital_tied_up?: number;
}

export interface InventoryProduct {
  id: string;
  slug: string;
  sku: string | null;
  price: number;
  retailValue: number;
  stock: number;
  on_hand: number;
  variant_count: number;
  reserved_quantity: number;
  available_quantity: number | null;
  deficit_quantity: number;
  brand: string | null;
  title: string;
  allTitles: string;
  image: string | null;
  categoryIds: string[];
}

export const INVENTORY_PAGE_SIZE = 25;
