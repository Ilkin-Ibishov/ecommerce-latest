import { Router } from "express";
import { z } from "zod";

export const router = Router();


export interface PostStocktakeRpcClient {
  rpc(
    fn: "post_stocktake",
    args: { p_stocktake_id: string; p_actor_id: string | undefined },
  ): Promise<{ error: { message: string } | null }>;
}

export interface RawStocktakeListRow {
  id: string;
  stocktake_number: string;
  title: string;
  status: "draft" | "posted" | "cancelled";
  is_opening_count: boolean;
  posting_date: string | null;
  transaction_id: string | null;
  created_by: string | null;
  posted_by: string | null;
  posted_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  stocktake_lines?: Array<{ id: string }> | null;
}

export interface RawStocktakeLineRow {
  id: string;
  stocktake_id: string;
  variant_id: string;
  counter_id: string;
  counted_quantity: number | string;
  location_note: string | null;
  created_at: string;
  updated_at: string;
  users?: { full_name?: string | null } | null;
}

export interface RawVariantTitleRow {
  id: string;
  sku: string | null;
  products?: {
    product_translations?: Array<{ lang_code: string; title: string }> | null;
  } | null;
}

export const createStocktakeSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  notes: z.string().nullable().optional(),
  is_opening_count: z.boolean().optional(),
  posting_date: z.string().nullable().optional(),
});

export const updateStocktakeSchema = z.object({
  title: z.string().trim().min(1, "Title cannot be empty").optional(),
  notes: z.string().nullable().optional(),
  posting_date: z.string().nullable().optional(),
});

export const resolveConflictSchema = z.object({
  variant_id: z.string().uuid(),
  resolution_type: z.enum(["sum", "override"]),
  chosen_line_id: z.string().uuid().nullable().optional(),
  resolved_quantity: z.number().finite().min(0).optional(),
});

export const openingCostsSchema = z.object({
  costs: z.array(
    z.object({
      variant_id: z.string().uuid(),
      opening_unit_cost: z.number().finite().min(0),
    }),
  ),
});

export function paramId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

export function pickProductTitle(v: RawVariantTitleRow | undefined): string | null {
  const translations = v?.products?.product_translations ?? [];
  return translations.find((t) => t.lang_code === "az")?.title ?? translations[0]?.title ?? null;
}
