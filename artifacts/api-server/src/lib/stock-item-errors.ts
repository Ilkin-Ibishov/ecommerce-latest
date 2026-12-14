import type { Request, Response } from "express";
import { extractDbErrorCode, mapDbError, sendDbError } from "./db-error";

/** One item a stock refusal names (S4): the ST082 uncounted list, or the ST060 items that have no cost. */
export interface StockItem {
  variant_id: string;
  sku: string | null;
  title: string | null;
  on_hand?: number;
}

/**
 * Parses a refusal's DETAIL: a JSON array of {variant_id, sku, title, on_hand?} (post_stocktake ST082 and ST060).
 * Anything that does not read as that list yields an empty list, so the answer keeps its status and error.
 */
export function stockItemsFromDetail(details: string | undefined): StockItem[] {
  if (!details) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(details);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const items: StockItem[] = [];
  for (const raw of parsed) {
    if (!raw || typeof raw !== "object") continue;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.variant_id !== "string") continue;
    items.push({
      variant_id: rec.variant_id,
      sku: typeof rec.sku === "string" ? rec.sku : null,
      title: typeof rec.title === "string" ? rec.title : null,
      ...(rec.on_hand !== undefined && rec.on_hand !== null ? { on_hand: Number(rec.on_hand) } : {}),
    });
  }
  return items;
}

const ITEM_CODES = new Set(["ST060", "ST061", "ST082"]);

/** Answers a database error; ST060, ST061 and ST082 carry the items their DETAIL names. */
export function sendStockItemsError(req: Request, res: Response, error: unknown): void {
  const code = extractDbErrorCode(error);
  if (code && ITEM_CODES.has(code)) {
    const mapped = mapDbError(error);
    const details = (error as { details?: unknown } | null)?.details;
    res.status(mapped.status).json({
      ...mapped.body,
      items: stockItemsFromDetail(typeof details === "string" ? details : undefined),
    });
    return;
  }
  sendDbError(req, res, error);
}
