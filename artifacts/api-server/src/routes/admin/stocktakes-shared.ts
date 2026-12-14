import { Router } from "express";
import { z } from "zod";
import {
  CreateStocktakeBody,
  UpdateStocktakeBody,
  PostStocktakeActionBody,
  ResolveStocktakeVariantBody,
  SetStocktakeOpeningCostsBody,
} from "@workspace/api-zod";

export const router = Router();


export interface PostStocktakeRpcClient {
  rpc(
    fn: "post_stocktake",
    args: {
      p_stocktake_id: string;
      p_actor_id: string | undefined;
      p_confirmed_uncounted: Array<{ variant_id: string; on_hand: number }> | null;
    },
  ): Promise<{ error: { message: string; code?: string; details?: string } | null }>;
  rpc(
    fn: "stocktake_uncounted",
    args: { p_stocktake_id: string },
  ): Promise<{
    data: Array<{ variant_id: string; sku: string | null; on_hand: number | string }> | null;
    error: { message: string; code?: string } | null;
  }>;
}

/** A full count's confirm: each listed item with the on hand the owner saw (S4 audit finding 2). */
export const postStocktakeSchema = PostStocktakeActionBody.extend({
  confirmed_uncounted: z.array(z.object({ variant_id: z.string().uuid(), on_hand: z.number().finite() })).optional(),
});

/**
 * S4 (rules §3): a stocktake takes the time it is posted, so a body that carries posting_date (any value, null too)
 * is refused. Parses to true when the key is there; a body that is not an object fails and the route's schema answers.
 */
export const postingDateProbe = z
  .object({})
  .passthrough()
  .transform((body) => Object.prototype.hasOwnProperty.call(body, "posting_date"));

export interface RawStocktakeListRow {
  id: string;
  stocktake_number: string;
  title: string;
  status: "draft" | "posted" | "cancelled";
  is_opening_count: boolean;
  is_full?: boolean;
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

export const createStocktakeSchema = CreateStocktakeBody.extend({
  title: z.string().trim().min(1, "Title is required"),
});

export const updateStocktakeSchema = UpdateStocktakeBody.extend({
  title: z.string().trim().min(1, "Title cannot be empty").optional(),
});

export const resolveConflictSchema = ResolveStocktakeVariantBody.extend({
  variant_id: z.string().uuid(),
  chosen_line_id: z.string().uuid().nullable().optional(),
  resolved_quantity: z.number().finite().min(0).optional(),
});

export const openingCostsSchema = SetStocktakeOpeningCostsBody.extend({
  costs: z.array(
    z.object({
      variant_id: z.string().uuid(),
      opening_unit_cost: z.number().finite().min(0),
      cost_is_free: z.boolean().optional(),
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

/** Ids per lookup: a list of hundreds of ids in one `in(...)` filter is longer than PostgREST takes in a URL. */
export const TITLE_LOOKUP_CHUNK = 100;

export interface VariantTitleDb {
  from(table: "product_variants"): {
    select(cols: string): {
      in(col: string, values: string[]): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
    };
  };
}

/** Titles of the variants, looked up in chunks (a full count's uncounted list can hold every item of the shop). */
export async function variantTitles(
  db: VariantTitleDb,
  ids: string[],
): Promise<{ titles: Map<string, string | null>; error: { message: string } | null }> {
  const titles = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += TITLE_LOOKUP_CHUNK) {
    const { data, error } = await db
      .from("product_variants")
      .select("id, sku, products(product_translations(lang_code, title))")
      .in("id", ids.slice(i, i + TITLE_LOOKUP_CHUNK));
    if (error) return { titles, error };
    for (const v of (data ?? []) as RawVariantTitleRow[]) titles.set(v.id, pickProductTitle(v));
  }
  return { titles, error: null };
}
