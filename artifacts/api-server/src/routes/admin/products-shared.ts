import type { Request, Response } from "express";
import { sendDbError } from "../../lib/db-error";

export function sendProductDbError(req: Request, res: Response, err: unknown): void {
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
