import { isCostRequired, readStockError, stockItemName, type StockErrorItem } from "@/lib/stock-items-error";

/** The "0 sayılacaq" list's state on the review page of a full count (rules §3, AC 20). */
export interface UncountedState {
  items: StockErrorItem[];
  loading: boolean;
  error: string | null;
  confirmed: boolean;
}

/** A full count posts only once its list has loaded and, when it holds items, the owner has ticked the confirm. */
export function uncountedBlocksPost(state: UncountedState): boolean {
  if (state.loading || state.error) return true;
  return state.items.length > 0 && !state.confirmed;
}

/**
 * POST /admin/stocktakes/:id/post: a full count sends each item it confirmed with the quantity shown, so a quantity
 * that changed since the tick is refused (ST082, audit finding 2); a partial one sends no body.
 */
export function postStocktakeInit(isFull: boolean, items: ReadonlyArray<StockErrorItem>): RequestInit {
  if (!isFull) return { method: "POST" };
  const confirmed = items.map((i) => ({ variant_id: i.variant_id, on_hand: i.on_hand ?? 0 }));
  return { method: "POST", body: JSON.stringify({ confirmed_uncounted: confirmed }) };
}

export type PostFailure =
  | { kind: "list_changed"; items: StockErrorItem[]; message: string }
  | { kind: "message"; message: string };

/**
 * Reads a refused post: ST082 brings the list as it is now (G-S4-7: shown again for a new confirm); ST060 names the
 * items with no cost, which the owner enters on the product page first.
 */
export function readPostFailure(err: unknown, t: (key: string) => string, fallback: string): PostFailure {
  // An AdminApiError carries the answer's JSON as `body`.
  const info = readStockError(err && typeof err === "object" && "body" in err ? (err as { body: unknown }).body : null);
  if (info.code === "ST082" || info.error === "uncounted_not_confirmed") {
    return { kind: "list_changed", items: info.items, message: t("Admin.StocktakeScope.listChanged") };
  }
  if (isCostRequired(info)) {
    const message = info.items.length > 0
      ? t("Admin.StockCost.required").replace("{items}", info.items.map(stockItemName).join(", "))
      : t("Admin.StockCost.requiredOne");
    return { kind: "message", message };
  }
  return { kind: "message", message: err instanceof Error && err.message ? err.message : fallback };
}
