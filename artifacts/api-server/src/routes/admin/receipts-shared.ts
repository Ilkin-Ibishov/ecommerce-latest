import { Router } from "express";
import { z } from "zod";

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
  goods_receipt_lines?: Array<{ id: string; quantity: number | string }> | null;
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
  } | null;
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
  suppliers?: { id: string; name: string } | null;
  goods_receipt_lines?: RawReceiptDetailLine[] | null;
}

export const createReceiptSchema = z.object({
  supplier_id: z.string().uuid().nullable().optional(),
  posting_date: z.string().nullable().optional(),
  reference_note: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  additional_costs: z.number().finite().min(0).nullable().optional(),
});

export const updateReceiptSchema = z.object({
  supplier_id: z.string().uuid().nullable().optional(),
  posting_date: z.string().nullable().optional(),
  reference_note: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  additional_costs: z.number().finite().min(0).nullable().optional(),
});

export const reverseReceiptSchema = z.object({
  reason: z.string().optional(),
});

export function paramId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

export function pickProductTitle(
  translations: Array<{ lang_code: string; title: string }> | null | undefined,
  sku: string | null | undefined,
): string {
  const list = translations ?? [];
  return list.find((t) => t.lang_code === "az")?.title ?? list[0]?.title ?? sku ?? "Product";
}
