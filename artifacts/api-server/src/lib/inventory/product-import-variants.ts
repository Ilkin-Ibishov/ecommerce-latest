/**
 * Variant writes for the product import (#257). Lives under lib/inventory so the invariant
 * allow-lists for variant_costs and the ledger apply; every quantity still goes through stock_movements.
 */
import type { ExistingVariant, ImportRow } from "../../services/product-import";
import { correctCostIfChanged, IMPORT_COST_NOTE, setOpeningCost } from "./variant-cost";

type Admin = NonNullable<Express.Request["admin"]>;

export async function defaultVariantId(admin: Admin, productId: string): Promise<{ id?: string; error?: unknown }> {
  const { data, error } = await admin.from("product_variants").select("id").eq("product_id", productId).eq("is_default", true).maybeSingle();
  return error ? { error } : { id: data?.id };
}

/** Finds or creates the product's option types and values and returns the value ids in option order. */
export async function ensureOptions(admin: Admin, productId: string, options: ImportRow["options"]): Promise<{ valueIds: string[]; error?: unknown }> {
  const valueIds: string[] = [];
  for (const [i, opt] of options.entries()) {
    const type = await admin.from("product_option_types")
      .upsert({ product_id: productId, name: opt.name, sort_order: i }, { onConflict: "product_id,name" }).select("id").single();
    if (type.error || !type.data) return { valueIds, error: type.error };
    const val = await admin.from("product_option_values")
      .upsert({ option_type_id: type.data.id, value: opt.value }, { onConflict: "option_type_id,value" }).select("id").single();
    if (val.error || !val.data) return { valueIds, error: val.error };
    valueIds.push(val.data.id);
  }
  return { valueIds };
}

export async function attachOptions(admin: Admin, variantId: string, valueIds: string[]): Promise<{ error?: unknown }> {
  if (valueIds.length === 0) return {};
  const { error } = await admin.from("variant_option_values")
    .upsert(valueIds.map((id) => ({ variant_id: variantId, option_value_id: id })), { onConflict: "variant_id,option_value_id", ignoreDuplicates: true });
  return { error };
}

async function moveStock(admin: Admin, variantId: string, delta: number, reason: "opening_balance" | "manual_adjustment", actorId: string) {
  return admin.from("stock_movements").insert({
    variant_id: variantId, quantity_delta: delta, reason, reference_type: "manual", actor_id: actorId, note: "Product import",
  });
}

export async function createVariant(admin: Admin, productId: string, row: ImportRow, valueIds: string[], sortOrder: number, actorId: string): Promise<{ error?: unknown }> {
  const track = row.trackStock ?? true;
  const { data, error } = await admin.from("product_variants")
    .insert({ product_id: productId, sku: row.sku, price: row.price as number, on_hand: 0, unit_of_measure: "pcs", track_stock: track, is_default: false, sort_order: sortOrder })
    .select("id").single();
  if (error || !data) return { error };
  const cleanup = async (err: unknown) => { await admin.from("product_variants").delete().eq("id", data.id); return { error: err }; };
  const attached = await attachOptions(admin, data.id, valueIds);
  if (attached.error) return cleanup(attached.error);
  // decideVariantAction refuses a new variant without a cost; the database checks it again.
  const cost = await setOpeningCost(admin, data.id, row.cost as number, row.costIsFree === true);
  if (cost.error) return cleanup(cost.error);
  if (track && row.stock && row.stock > 0) {
    const mv = await moveStock(admin, data.id, row.stock, "opening_balance", actorId);
    if (mv.error) return cleanup(mv.error);
  }
  return {};
}

export async function updateVariant(admin: Admin, ex: ExistingVariant, row: ImportRow, actorId: string): Promise<{ error?: unknown }> {
  if (row.price !== undefined && row.price !== ex.price) {
    const { error } = await admin.from("product_variants").update({ price: row.price }).eq("id", ex.variantId);
    if (error) return { error };
  }
  if (row.cost !== undefined) {
    const { error } = await correctCostIfChanged(admin, ex.variantId, row.cost, IMPORT_COST_NOTE, actorId, row.costIsFree === true);
    if (error) return { error };
  }
  if (row.stock !== undefined && ex.trackStock && row.stock !== ex.onHand) {
    const { error } = await moveStock(admin, ex.variantId, row.stock - ex.onHand, "manual_adjustment", actorId);
    if (error) return { error };
  }
  return {};
}
