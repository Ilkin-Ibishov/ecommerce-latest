import { Router, type IRouter } from "express";
import multer from "multer";
import type { DbHandle } from "../lib/store-db";

export const router: IRouter = Router();

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const MAX_IMAGES_PER_PRODUCT = 5;
export const BARCODE_DAILY_LIMIT = 100;
export const BARCODE_SERVICE_KEY = "barcode-lookup";

/** Multer configured for in-memory storage, 5 MB limit */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single("file");

export function uploadProductImageMiddleware(
  req: import("express").Request,
  res: import("express").Response,
  next: import("express").NextFunction,
): void {
  upload(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({ error: "File exceeds the maximum allowed size of 5 MB" });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });
}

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

/**
 * Extract the storage path from a Supabase public URL for deletion.
 */
export function extractStoragePath(url: string): string | null {
  const marker = "/storage/v1/object/public/site-assets/";
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const path = url.slice(idx + marker.length);
  return path || null;
}
