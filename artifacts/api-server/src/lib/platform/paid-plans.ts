/**
 * The paid plan each store has now, for the platform screens (store list, store page, analytics; issue #378).
 * Plan state lives in store_plan_invoices of the shared database, not in the control plane (decisions.md
 * 2026-12-13), so the platform reads it from there through control_plane.stores.shared_store_id.
 * Pure: no I/O. The plan in force is chosen as planAt does: the highest plan whose paid period covers now.
 */
import { isPlanId, planRank, type PlanId } from "./plan-catalog";

export interface PaidInvoiceRow {
  store_id: string;
  plan: string;
  billing_interval: string;
  amount: number | string;
  status: string;
  period_start: string | null;
  period_end: string | null;
}

export interface PaidPlan {
  plan: PlanId;
  /** What the store pays per month for the plan in force: a yearly invoice is spread over its 12 months. */
  monthly: number;
}

const t = (iso: string | null): number => (iso ? new Date(iso).getTime() : NaN);

/** Monthly amount of one paid invoice. A year costs ten months' price (bible §7) and covers twelve. */
export function monthlyAmount(row: Pick<PaidInvoiceRow, "amount" | "billing_interval">): number {
  const amount = Number(row.amount);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return row.billing_interval === "yearly" ? amount / 12 : amount;
}

/** Shared store id → the paid plan in force at `now`. Stores with nothing paid for now are absent. */
export function paidPlansByStore(rows: readonly PaidInvoiceRow[], now: Date): Map<string, PaidPlan> {
  const at = now.getTime();
  const out = new Map<string, PaidPlan>();
  for (const r of rows) {
    if (r.status !== "paid" || !isPlanId(r.plan)) continue;
    if (!(t(r.period_start) <= at && at < t(r.period_end))) continue;
    const prev = out.get(r.store_id);
    if (prev && planRank(prev.plan) >= planRank(r.plan)) continue;
    out.set(r.store_id, { plan: r.plan, monthly: monthlyAmount(r) });
  }
  return out;
}
