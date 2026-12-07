export interface LowStockSignalVariant {
  variant_id: string;
  product_id: string;
  product_title: string | null;
  variant_sku: string | null;
  available_quantity: number;
  threshold: number;
  status: "out" | "low";
}
