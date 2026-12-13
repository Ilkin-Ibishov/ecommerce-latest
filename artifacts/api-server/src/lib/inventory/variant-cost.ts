import type { DbHandle } from "../store-db";

// Cost writes go only through the database functions (S3): set_opening_cost for a new variant,
// correct_variant_cost for a later change. The cost tables refuse direct writes.

export const DEFAULT_COST_NOTE = "Cost edited in the product form";
export const IMPORT_COST_NOTE = "Product import";

type CostError = { message: string; code?: string } | null;

export async function setOpeningCost(
  db: DbHandle,
  variantId: string,
  cost: number,
  isFree: boolean,
): Promise<{ error: CostError }> {
  const { error } = await db.rpc("set_opening_cost", {
    p_variant_id: variantId,
    p_cost: cost,
    p_is_free: isFree,
  });
  return { error };
}

// Records a correction only when the cost shown (2 decimals) changes, so saving a form unchanged
// writes nothing. The kept average has 4 decimals; the owner edits the 2-decimal figure.
export async function correctCostIfChanged(
  db: DbHandle,
  variantId: string,
  newCost: number,
  note: string | null | undefined,
  actorId: string,
  isFree = false,
): Promise<{ error: CostError; corrected: boolean }> {
  const { data: current, error: readErr } = await db
    .from("variant_costs")
    .select("cost_price")
    .eq("variant_id", variantId)
    .maybeSingle();
  if (readErr) return { error: readErr, corrected: false };
  if (current && Number(current.cost_price) === Math.round(newCost * 100) / 100) {
    return { error: null, corrected: false };
  }
  const { error } = await db.rpc("correct_variant_cost", {
    p_variant_id: variantId,
    p_new_cost: newCost,
    p_note: note && note.trim() ? note.trim() : DEFAULT_COST_NOTE,
    p_actor_id: actorId,
    p_is_free: isFree,
  });
  return { error, corrected: !error };
}
