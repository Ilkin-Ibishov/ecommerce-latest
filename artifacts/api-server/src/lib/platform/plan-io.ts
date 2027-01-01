/**
 * Reads a store's plan rows from the shared database (design note s15-plans-and-trial §3).
 * Platform data: every query names the store id, and one store's reads run under that store's client (#367).
 */
import { getAdminSupabase } from "../supabase";
import { PLATFORM_SCOPE } from "../service-scope";
import { planState, type PlanInvoiceRow, type PlanState } from "./plan-state";
import { paidPlansByStore, type PaidPlan } from "./paid-plans";

export class PlanReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanReadError";
  }
}

export const INVOICE_COLUMNS =
  "id, store_id, plan, billing_interval, amount, currency, status, claimed_at, decided_at, period_start, period_end, created_at";

export interface StorePlanRecord {
  store: { id: string; slug: string; status: string; trial_ends_at: string | null; trial_expired_at: string | null };
  invoices: PlanInvoiceRow[];
}

export async function loadStorePlan(storeId: string): Promise<StorePlanRecord | null> {
  const { data: store, error } = await getAdminSupabase(storeId)
    .from("stores")
    .select("id, slug, status, trial_ends_at, trial_expired_at")
    .eq("id", storeId)
    .maybeSingle();
  if (error) throw new PlanReadError(`store read failed: ${error.message}`);
  if (!store) return null;
  const { data: invoices, error: invErr } = await getAdminSupabase(storeId)
    .from("store_plan_invoices")
    .select(INVOICE_COLUMNS)
    .eq("store_id", storeId)
    .order("created_at", { ascending: true });
  if (invErr) throw new PlanReadError(`plan invoices read failed: ${invErr.message}`);
  return { store, invoices: invoices ?? [] };
}

/** The store's plan state now. A store that does not exist reads as "none" (no limits, never paused). */
export async function loadPlanState(storeId: string, now: Date = new Date()): Promise<PlanState> {
  const rec = await loadStorePlan(storeId);
  return planState(rec?.store ?? { trial_ends_at: null }, rec?.invoices ?? [], now);
}

/**
 * Shared store id → the paid plan in force at `now` (issue #378). Reads only paid invoices whose period has not
 * ended; pass storeIds to read some stores only.
 */
export async function loadPaidPlans(now: Date = new Date(), storeIds?: readonly string[]): Promise<Map<string, PaidPlan>> {
  if (storeIds && storeIds.length === 0) return new Map();
  // Across stores: a read, so a platform client (#367).
  let q = getAdminSupabase(PLATFORM_SCOPE)
    .from("store_plan_invoices")
    .select("store_id, plan, billing_interval, amount, status, period_start, period_end")
    .eq("status", "paid")
    .gt("period_end", now.toISOString());
  if (storeIds) q = q.in("store_id", [...storeIds]);
  const { data, error } = await q;
  if (error) throw new PlanReadError(`paid plans read failed: ${error.message}`);
  return paidPlansByStore(data ?? [], now);
}

export type UsageResource = "products" | "staff_seats";

/**
 * Live counts that plan limits apply to. Products (rule 07, #658): active products, plus hidden and archived ones
 * while they still have stock, counted by the database's plan_product_count so the API and the limit trigger agree.
 */
export async function countPlanUsage(storeId: string, resource: UsageResource): Promise<number> {
  if (resource === "products") {
    const { data, error } = await getAdminSupabase(storeId).rpc("plan_product_count", { p_store_id: storeId });
    if (error) throw new PlanReadError(`product count failed: ${error.message}`);
    return Number(data ?? 0);
  }
  const { count, error } = await getAdminSupabase(storeId)
    .from("users")
    .select("id", { count: "exact", head: true })
    .eq("store_id", storeId)
    .in("role", ["staff", "courier"]);
  if (error) throw new PlanReadError(`staff count failed: ${error.message}`);
  return count ?? 0;
}

/**
 * Writes the limits in force to `store_plan_limits`, which the database checks under a per-store lock when a
 * product or staff seat is added (#325). NULL is no limit. Called before every create that a limit covers.
 */
export async function writePlanLimits(storeId: string, limits: { products: number | null; staff: number | null } | null): Promise<void> {
  const { error } = await getAdminSupabase(storeId)
    .from("store_plan_limits")
    .upsert({ store_id: storeId, products: limits?.products ?? null, staff: limits?.staff ?? null, updated_at: new Date().toISOString() });
  if (error) throw new PlanReadError(`plan limits write failed: ${error.message}`);
}
