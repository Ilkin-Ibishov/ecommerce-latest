import { z } from "zod";
import type { Request, Response } from "express";
import { extractDbErrorCode, mapDbError, sendDbError } from "../../lib/db-error";

export function isDuplicateBarcodeError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const rec = err as { code?: unknown; message?: unknown; details?: unknown };
  if (rec.code !== "23505") return false;
  const msg = `${typeof rec.message === "string" ? rec.message : ""} ${typeof rec.details === "string" ? rec.details : ""}`;
  return /uq_variant_barcodes_store_barcode|uq_variant_barcodes_variant_barcode|\(store_id,\s*barcode\)|\(variant_id,\s*barcode\)/i.test(msg);
}

export function sendBarcodeConflictIfDuplicate(res: Response, err: unknown): boolean {
  if (!isDuplicateBarcodeError(err)) return false;
  res.status(409).json({
    error: "This barcode is already assigned to another product in this shop.",
    code: "variant_barcodes_store_barcode_key",
  });
  return true;
}

export function sendProductDbError(req: Request, res: Response, err: unknown): void {
  if (sendBarcodeConflictIfDuplicate(res, err)) return;
  if (err && typeof err === "object") {
    const rec = err as { code?: unknown; message?: unknown; details?: unknown };
    const code = typeof rec.code === "string" ? rec.code : "";
    const msg = `${typeof rec.message === "string" ? rec.message : ""} ${typeof rec.details === "string" ? rec.details : ""}`;
    if (code === "23505") {
      if (/products_store_slug_key|products_slug_key|\(store_id,\s*slug\)|\(slug\)/i.test(msg)) {
        res.status(409).json({ error: "This slug is already in use.", code: "products_slug_key" });
        return;
      }
      if (/products_store_sku_key|product_variants_store_sku_key|products_sku_key|product_variants_sku_key|\(store_id,\s*sku\)|\(sku\)/i.test(msg)) {
        res.status(409).json({ error: "This SKU is already in use.", code: "products_sku_key" });
        return;
      }
    }
  }
  sendDbError(req, res, err);
}

/** Deleting a product is refused by the database when it has stock or sales history: 23503 (a foreign key) or ST062 (the cost ledger is append-only). */
export const PRODUCT_HAS_HISTORY = "product_has_history";
export function isProductHistoryRefusal(err: unknown): boolean {
  const code = extractDbErrorCode(err);
  return code === "23503" || code === "ST062";
}

const uuidSchema = z.string().uuid();

export async function validateCategoryIds(
  admin: NonNullable<Express.Request["admin"]>,
  categoryIds: unknown,
): Promise<string | null> {
  if (!Array.isArray(categoryIds) || categoryIds.length === 0) return null;
  const uniqueIds: string[] = [];
  for (const raw of categoryIds) {
    if (typeof raw !== "string" || !uuidSchema.safeParse(raw).success) {
      return `Invalid category_id: ${String(raw)}`;
    }
    if (!uniqueIds.includes(raw)) uniqueIds.push(raw);
  }
  // S12b: one category per product (design note categories-and-delivery-methods.md §2 rule 2).
  if (uniqueIds.length > 1) return "A product belongs to one category";
  const { data: existing, error } = await admin
    .from("categories")
    .select("id")
    .in("id", uniqueIds);
  if (error) return mapDbError(error).body.error;
  const found = new Set((existing ?? []).map((c) => c.id));
  const missing = uniqueIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    return `Unknown category_id(s): ${missing.join(", ")}`;
  }
  return null;
}

export function validateDuplicateImageUrls(images: unknown): string | null {
  if (!Array.isArray(images) || images.length === 0) return null;
  const seen = new Set<string>();
  for (const img of images) {
    if (typeof img !== "object" || img === null || !("url" in img) || typeof img.url !== "string") {
      return "Invalid image entry";
    }
    if (seen.has(img.url)) {
      return `Duplicate image URL: ${img.url}`;
    }
    seen.add(img.url);
  }
  return null;
}
