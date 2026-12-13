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
// A variant with no opening cost yet (a copied product whose source had none, #315) takes the entered
// cost as its opening cost instead; set_opening_cost refuses (ST062) once stock moved, and then it is
// a correction like any other.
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
    .select("cost_price, opening_cost")
    .eq("variant_id", variantId)
    .maybeSingle();
  if (readErr) return { error: readErr, corrected: false };
  if (!current || current.opening_cost === null) {
    const { error: openErr } = await setOpeningCost(db, variantId, newCost, isFree);
    if (!openErr) return { error: null, corrected: true };
    if (openErr.code !== "ST062") return { error: openErr, corrected: false };
  }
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
