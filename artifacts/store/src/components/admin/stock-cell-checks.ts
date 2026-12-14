/** Checks and body for the product list's quick stock edit (PATCH /admin/products/:id/stock). */
export interface QuickStockInput {
  value: string;
  initialStock: number;
  reason: string;
  writeOffReason: string;
}

export type QuickStockResult =
  | { kind: "unchanged" }
  | { kind: "error"; messageKey: string }
  | { kind: "send"; body: { stock: number; reason: string; write_off_reason?: string } };

/** A write-off must lower stock and name one of the six reasons (rules §3); the API checks the same. */
export function checkQuickStock(input: QuickStockInput): QuickStockResult {
  const stock = Number(input.value.trim());
  if (input.value.trim() === "" || !Number.isInteger(stock) || stock < 0) {
    return { kind: "error", messageKey: "Admin.StockCell.invalidNumber" };
  }
  if (stock === input.initialStock) return { kind: "unchanged" };
  if (input.reason !== "damage_write_off") return { kind: "send", body: { stock, reason: input.reason } };
  if (stock > input.initialStock) return { kind: "error", messageKey: "Admin.WriteOffReasons.mustLower" };
  if (!input.writeOffReason) return { kind: "error", messageKey: "Admin.WriteOffReasons.required" };
  return { kind: "send", body: { stock, reason: input.reason, write_off_reason: input.writeOffReason } };
}
