/** Stock tone of design D: out = red, low = amber, ok = ink. */
export type StockTone = "out" | "low" | "ok";

/**
 * Tone of a stock number. `low` is the caller's own idea of "few left" (a product's threshold,
 * the backend low-stock signal); this helper never invents a threshold of its own.
 */
export function stockTone(qty: number | null | undefined, low: boolean): StockTone {
  if (qty !== null && qty !== undefined && qty <= 0) return "out";
  return low ? "low" : "ok";
}

export const stockToneText: Record<StockTone, string> = {
  out: "text-destructive",
  low: "text-warning",
  ok: "text-foreground",
};

export const stockTonePill: Record<StockTone, string> = {
  out: "bg-destructive/10 text-destructive",
  low: "bg-warning/10 text-warning",
  ok: "bg-secondary text-foreground",
};

export const stockToneBar: Record<StockTone, string> = {
  out: "bg-destructive",
  low: "bg-warning",
  ok: "bg-foreground",
};
