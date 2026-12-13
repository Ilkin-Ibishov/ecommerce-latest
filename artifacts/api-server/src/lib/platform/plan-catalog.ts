/**
 * The three Satio plans (bible §7, design note s15-plans-and-trial §1). Pure data.
 * The landing shows the same numbers from artifacts/store/src/lib/landing/platform-config.json; a unit test
 * keeps the two in step (tests/unit/plan-catalog.test.ts).
 */

export type PlanId = "start" | "business" | "pro";
export type BillingInterval = "monthly" | "yearly";

export interface PlanLimits {
  /** Products that count toward the limit; null means no limit. */
  products: number | null;
  /** Seller and courier accounts; the owner is not counted. */
  staff: number;
}

export interface PlanDef {
  id: PlanId;
  /** Price of one month in AZN. */
  monthly: number;
  /** Sales points on the landing. Not counted in v1: a store has one location (bible §7). */
  points: number;
  limits: PlanLimits;
  /** The owner may connect their own domain (bible §1). */
  ownDomain: boolean;
}

export const PLAN_IDS: readonly PlanId[] = ["start", "business", "pro"];

export const PLANS: Readonly<Record<PlanId, PlanDef>> = {
  start: { id: "start", monthly: 19, points: 1, limits: { products: 200, staff: 2 }, ownDomain: false },
  business: { id: "business", monthly: 49, points: 1, limits: { products: 1000, staff: 5 }, ownDomain: false },
  pro: { id: "pro", monthly: 99, points: 3, limits: { products: null, staff: 15 }, ownDomain: true },
};

/** A year costs ten months' price (bible §7). */
export const YEAR_MONTHS_CHARGED = 10;

/** During the free trial a store works with the Biznes limits and has no own domain. */
export const TRIAL_LIMITS: PlanLimits = PLANS.business.limits;

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === "string" && (PLAN_IDS as readonly string[]).includes(v);
}

export function isBillingInterval(v: unknown): v is BillingInterval {
  return v === "monthly" || v === "yearly";
}

export function planRank(id: PlanId): number {
  return PLAN_IDS.indexOf(id) + 1;
}

export function planPrice(id: PlanId, interval: BillingInterval): number {
  const m = PLANS[id].monthly;
  return interval === "yearly" ? m * YEAR_MONTHS_CHARGED : m;
}
