import { Router, type IRouter } from "express";
import { createSingleFileUpload } from "../lib/single-file-upload";
import type { DbHandle } from "../lib/store-db";
import { mapDbError } from "../lib/db-error";

export const router: IRouter = Router();

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const MAX_IMAGES_PER_PRODUCT = 20;
export const BARCODE_DAILY_LIMIT = 100;
export const BARCODE_SERVICE_KEY = "barcode-lookup";

export const uploadProductImageMiddleware = createSingleFileUpload(5 * 1024 * 1024, "5 MB");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Extract a scalar string from Express 5 params (can be string | string[]).
 */
export function paramStr(value: string | string[]): string {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Verify that a product exists. Returns true if found, false otherwise.
 */
export async function productExists(admin: DbHandle, productId: string): Promise<boolean> {
  const { data } = await admin
    .from("products")
    .select("id")
    .eq("id", productId)
    .single();
  return !!data;
}

/**
 * Get the current image count for a product.
 */
export async function getImageCount(admin: DbHandle, productId: string): Promise<number> {
  const { count } = await admin
    .from("product_images")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId);
  return count ?? 0;
}

/**
 * Get the next sort_order value for a product.
 */
export async function getNextSortOrder(admin: DbHandle, productId: string): Promise<number> {
  const { data } = await admin
    .from("product_images")
    .select("sort_order")
    .eq("product_id", productId)
    .order("sort_order", { ascending: false })
    .limit(1);
  if (!data || data.length === 0) return 0;
  return data[0].sort_order + 1;
}

/** Validate that an optional variant_id belongs to the given product in the current store. */
export async function validateImageVariantId(
  admin: DbHandle,
  productId: string,
  variantId: string | null | undefined,
): Promise<{ ok: true; value: string | null } | { ok: false; status: number; error: string }> {
  if (!variantId) return { ok: true, value: null };
  const { data: variant, error } = await admin
    .from("product_variants")
    .select("id, product_id")
    .eq("id", variantId)
    .maybeSingle();
  if (error) {
    const mapped = mapDbError(error);
    return { ok: false, status: mapped.status, error: String(mapped.body.error ?? "Failed to validate variant") };
  }
  if (!variant) return { ok: false, status: 404, error: "Variant not found" };
  if (variant.product_id !== productId) {
    return { ok: false, status: 409, error: "image_variant_product_mismatch" };
  }
  return { ok: true, value: variant.id };
}
