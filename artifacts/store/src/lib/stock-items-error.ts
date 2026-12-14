import { UpdateProductStockRequestWriteOffReason } from "@workspace/api-client-react";

/** One item a stock refusal names (API `StockItemsError.items`): ST060 has no cost, ST082 the "0 sayılacaq" list. */
export interface StockErrorItem {
  variant_id: string;
  sku: string | null;
  title: string | null;
  on_hand?: number;
}

export interface StockErrorInfo {
  error: string | null;
  code: string | null;
  items: StockErrorItem[];
}

/** The six write-off reasons, read from the API contract so the screen can never offer one the API refuses (no theft). */
export const WRITE_OFF_REASONS = Object.values(UpdateProductStockRequestWriteOffReason);

/** Reads `{error, code, items}` from an error body (an ApiError's `body`, or a parsed JSON answer). */
export function readStockError(body: unknown): StockErrorInfo {
  const obj = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: StockErrorItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.variant_id !== "string") continue;
    items.push({
      variant_id: rec.variant_id,
      sku: typeof rec.sku === "string" ? rec.sku : null,
      title: typeof rec.title === "string" ? rec.title : null,
      ...(typeof rec.on_hand === "number" ? { on_hand: rec.on_hand } : {}),
    });
  }
  return {
    error: typeof obj.error === "string" ? obj.error : null,
    code: typeof obj.code === "string" ? obj.code : null,
    items,
  };
}

/** True when the refusal is #321's "this item has no cost" (ST060). */
export function isCostRequired(info: StockErrorInfo): boolean {
  return info.code === "ST060" || info.error === "cost_required";
}

/** A short name for an item in a message: its title, else its SKU, else the start of its id. */
export function stockItemName(item: StockErrorItem): string {
  return item.title || item.sku || item.variant_id.slice(0, 8);
}
