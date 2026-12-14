import { readStockError, stockItemName } from "@/lib/stock-items-error";
import type { VarianceItemResponse } from "./types";

/**
 * The opening count's cost column (rules §2 and §3, audit findings 1 and 4): an item that already has a cost keeps
 * it and takes no opening cost here; any other item needs a price, and 0 counts only with the "pulsuz" tick.
 */
export type CostInputs = Record<string, string>;
export type FreeInputs = Record<string, boolean>;

export interface OpeningCostRow {
  variant_id: string;
  opening_unit_cost: number;
  cost_is_free?: true;
}

export type OpeningCostsBuild =
  | { ok: true; costs: OpeningCostRow[] }
  | { ok: false; reason: "invalid" | "free_tick_required"; item: VarianceItemResponse };

/** True when the opening count sets this item's cost: the item has no cost of its own yet. */
export function takesOpeningCost(item: VarianceItemResponse): boolean {
  return item.has_cost !== true;
}

/** True when the item takes an opening cost and none is saved yet. */
export function missingOpeningCost(item: VarianceItemResponse): boolean {
  return takesOpeningCost(item) && item.opening_unit_cost == null;
}

export function initialCostInputs(items: ReadonlyArray<VarianceItemResponse>): CostInputs {
  const next: CostInputs = {};
  for (const item of items) next[item.variant_id] = item.opening_unit_cost != null ? String(item.opening_unit_cost) : "";
  return next;
}

export function initialFreeInputs(items: ReadonlyArray<VarianceItemResponse>): FreeInputs {
  const next: FreeInputs = {};
  for (const item of items) next[item.variant_id] = item.opening_cost_is_free === true;
  return next;
}

/** True when a cost or a tick on screen differs from what is saved. */
export function hasUnsavedOpeningCosts(
  items: ReadonlyArray<VarianceItemResponse>,
  costInputs: CostInputs,
  freeInputs: FreeInputs,
): boolean {
  return items.filter(takesOpeningCost).some((it) => {
    const saved = it.opening_unit_cost != null ? String(it.opening_unit_cost) : "";
    return (costInputs[it.variant_id] ?? "") !== saved || (freeInputs[it.variant_id] ?? false) !== (it.opening_cost_is_free === true);
  });
}

/** The rows to save: a blank cost is skipped unless ticked free; 0 without the tick is refused before sending. */
export function buildOpeningCosts(
  items: ReadonlyArray<VarianceItemResponse>,
  costInputs: CostInputs,
  freeInputs: FreeInputs,
): OpeningCostsBuild {
  const costs: OpeningCostRow[] = [];
  for (const item of items) {
    if (!takesOpeningCost(item)) continue;
    const raw = (costInputs[item.variant_id] ?? "").trim();
    const free = freeInputs[item.variant_id] === true;
    if (raw === "" && !free) continue;
    const parsed = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return { ok: false, reason: "invalid", item };
    if (parsed === 0 && !free) return { ok: false, reason: "free_tick_required", item };
    costs.push({ variant_id: item.variant_id, opening_unit_cost: parsed, ...(parsed === 0 ? { cost_is_free: true as const } : {}) });
  }
  return { ok: true, costs };
}

/** Reads a refused save: ST061 names items at 0 without the tick, ST062 items that already have a cost. */
export function readOpeningCostsFailure(err: unknown, t: (key: string) => string, fallback: string): string {
  const info = readStockError(err && typeof err === "object" && "body" in err ? (err as { body: unknown }).body : null);
  const names = info.items.map(stockItemName).join(", ");
  if (info.code === "ST061") return t("Admin.Stocktakes.openingCostFreeTickRequired").replace("{items}", names);
  if (info.code === "ST062") return t("Admin.Stocktakes.openingCostHasCost").replace("{items}", names);
  return err instanceof Error && err.message ? err.message : fallback;
}
