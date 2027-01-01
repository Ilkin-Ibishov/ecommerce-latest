import { CreateGoodsReceiptBody, ReverseGoodsReceiptActionBody, UpdateGoodsReceiptBody } from "@workspace/api-zod";
import { Router } from "express";

export const router = Router();

export interface ReceiptsRpcClient {
  rpc(
    fn: "post_goods_receipt",
    args: { p_receipt_id: string; p_actor_id: string | undefined },
  ): Promise<{ error: { message: string } | null }>;
  rpc(
    fn: "reverse_goods_receipt",
    args: { p_receipt_id: string; p_actor_id: string | undefined; p_reason: string },
  ): Promise<{ error: { message: string } | null }>;
}

export interface RawReceiptListRow {
  id: string;
  receipt_number: string;
  posting_date: string;
  reference_note: string | null;
  note: string | null;
  status: "draft" | "posted" | "reversed";
  transaction_id: string | null;
  created_at: string;
  updated_at: string;
  suppliers?: { id: string; name: string } | null;
}

export interface RawReceiptDetailLine {
  id: string;
  receipt_id: string;
  variant_id: string;
  quantity: number | string;
  sort_order: number;
  created_at: string;
  product_variants?: {
    id: string;
    sku: string | null;
    price: number | string;
    unit_of_measure: string | null;
    products?: {
      id: string;
      product_translations?: Array<{ lang_code: string; title: string }> | null;
    } | null;
    variant_option_values?: Array<{
      product_option_values?: { value: string; product_option_types?: { id: string; sort_order: number } | null } | null;
    }> | null;
  } | null;
  /** Selected only for money.view. */
  goods_receipt_line_costs?: LineCost | LineCost[] | null;
}

interface LineCost {
  unit_cost: number | string;
}

export interface RawReceiptDetailRow {
  id: string;
  receipt_number: string;
  supplier_id: string | null;
  posting_date: string;
  reference_note: string | null;
  note: string | null;
  status: "draft" | "posted" | "reversed";
  transaction_id: string | null;
  created_at: string;
  updated_at: string;
  copied_from_id: string | null;
  posted_at: string | null;
  posted_by_user?: { full_name: string | null } | null;
  suppliers?: { id: string; name: string } | null;
  goods_receipt_lines?: RawReceiptDetailLine[] | null;
}

// Bodies come from the OpenAPI spec (generated into @workspace/api-zod).
export const createReceiptSchema = CreateGoodsReceiptBody;
export const updateReceiptSchema = UpdateGoodsReceiptBody;
export const reverseReceiptSchema = ReverseGoodsReceiptActionBody;

export { normalizeParam as paramId } from "../../lib/param";

type RawVariantOptionValues = NonNullable<RawReceiptDetailLine["product_variants"]>["variant_option_values"];

/** The variant's option values (Qırmızı, Böyük), in the order of the product's options. */
export function variantOptionValues(values: RawVariantOptionValues): string[] {
  return (values ?? [])
    .flatMap((v) => (v.product_option_values ? [v.product_option_values] : []))
    .sort((a, b) => {
      const [x, y] = [a.product_option_types, b.product_option_types];
      return (x?.sort_order ?? 0) - (y?.sort_order ?? 0) || (x?.id ?? "").localeCompare(y?.id ?? "");
    })
    .map((v) => v.value);
}

/** The variant's option values (Qırmızı, Böyük), in the order of the product's options. */
export function optionValues(line: RawReceiptDetailLine): string[] {
  return variantOptionValues(line.product_variants?.variant_option_values);
}

/** Null when no cost was typed yet. */
export function lineCost(line: RawReceiptDetailLine): number | null {
  const row = Array.isArray(line.goods_receipt_line_costs) ? line.goods_receipt_line_costs[0] : line.goods_receipt_line_costs;
  return row ? Number(row.unit_cost) : null;
}

/** reverse_goods_receipt keeps the reason in the note of each of its movements, after this start. */
export function reversalReason(note: string | null | undefined, receiptNumber: string): string | null {
  const start = `Reversal of receipt ${receiptNumber}: `;
  return note?.startsWith(start) ? note.slice(start.length).trim() || null : null;
}

export function pickProductTitle(
  translations: Array<{ lang_code: string; title: string }> | null | undefined,
  sku: string | null | undefined,
): string {
  const list = translations ?? [];
  return list.find((t) => t.lang_code === "az")?.title ?? list[0]?.title ?? sku ?? "Product";
}
