/**
 * Platform analytics aggregation — pure functions.
 *
 * Feature: super-admin-platform
 * Requirements: 19.1, 19.2, 19.3, 19.8, 19.9
 *
 * Logic:
 * - MRR: sum of what each store pays per month for its paid plan in force now (store_plan_invoices of the
 *   shared database, issue #378; a yearly invoice counts amount/12), formatted to 2dp string. It does not
 *   look at the registry's subscription_status, which v1 billing does not keep in step.
 * - active_count: stores where subscription_status === 'active'
 * - past_due_count: stores where subscription_status === 'past_due'
 * - cancelled_count: stores where subscription_status === 'cancelled'
 * - new_stores: stores whose created_at is within [periodFrom, periodTo] inclusive
 * - churned_stores: transitions where new_status === 'cancelled' within period
 * - revenue_by_plan: for each v1 plan (start, business, pro, in that order), the same monthly sum over the
 *   stores paying for it now, formatted to 2dp
 * - All counts are non-negative integers; monetary values are 2dp strings
 * - Empty input → all zeros
 * - NEVER reads raw store data — only the registry, the audit log and the stores' plan invoices
 *
 * Pure function for Property 31 testing.
 */

import { PLAN_IDS, type PlanId } from './plan-catalog';
import type { PaidPlan } from './paid-plans';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface StoreRecord {
  id: string;
  subscription_status: 'trialing' | 'active' | 'past_due' | 'cancelled';
  /** The paid plan in force now and its monthly amount; null when nothing is paid for now. */
  paid: PaidPlan | null;
  created_at: string; // ISO
}

export interface StatusTransitionRecord {
  store_id: string;
  new_status: string;
  timestamp: string; // ISO
}

export interface AnalyticsResult {
  mrr: string; // monetary 2dp string e.g. "4950.00"
  active_count: number;
  past_due_count: number;
  cancelled_count: number;
  new_stores: number; // created within period
  churned_stores: number; // transitioned to cancelled within period
  revenue_by_plan: Array<{ plan_id: string; plan_name: string; revenue: string }>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Format a number to a 2-decimal-place string (monetary).
 * Uses fixed-point representation; negative values are clamped to "0.00".
 */
function formatMoney(value: number): string {
  if (value < 0 || !isFinite(value)) {
    return '0.00';
  }
  return value.toFixed(2);
}

/**
 * Check whether a timestamp (ISO string) falls within [from, to] inclusive.
 * Comparison is done at date granularity (YYYY-MM-DD) to match the period endpoints.
 */
function isWithinPeriod(timestamp: string, periodFrom: string, periodTo: string): boolean {
  const tsDate = new Date(timestamp);
  if (isNaN(tsDate.getTime())) {
    return false;
  }

  // Normalize all to date strings for inclusive comparison
  const tsDateStr = tsDate.toISOString().slice(0, 10);
  const fromStr = periodFrom.slice(0, 10);
  const toStr = periodTo.slice(0, 10);

  return tsDateStr >= fromStr && tsDateStr <= toStr;
}

// ---------------------------------------------------------------------------
// Main aggregation function
// ---------------------------------------------------------------------------

/**
 * Compute platform analytics from Control_Plane records.
 *
 * All figures are derived only from the provided records — never from any
 * Store's raw domain data (R19.8). Returns zeros for empty inputs (R19.9).
 */
export function computeAnalytics(input: {
  stores: StoreRecord[];
  transitions: StatusTransitionRecord[];
  periodFrom: string; // ISO date
  periodTo: string; // ISO date
}): AnalyticsResult {
  const { stores, transitions, periodFrom, periodTo } = input;

  // --- Status counts (from current snapshot, not period-scoped) ---
  let activeCount = 0;
  let pastDueCount = 0;
  let cancelledCount = 0;

  for (const store of stores) {
    switch (store.subscription_status) {
      case 'active':
        activeCount++;
        break;
      case 'past_due':
        pastDueCount++;
        break;
      case 'cancelled':
        cancelledCount++;
        break;
    }
  }

  // --- MRR and revenue by plan: what the stores pay per month for the plan in force ---
  let mrrTotal = 0;
  const revenueByPlanMap = new Map<PlanId, number>();
  for (const store of stores) {
    if (store.paid == null) continue;
    mrrTotal += store.paid.monthly;
    revenueByPlanMap.set(store.paid.plan, (revenueByPlanMap.get(store.paid.plan) ?? 0) + store.paid.monthly);
  }

  // --- New stores: created_at within [periodFrom, periodTo] inclusive ---
  let newStores = 0;
  for (const store of stores) {
    if (isWithinPeriod(store.created_at, periodFrom, periodTo)) {
      newStores++;
    }
  }

  // --- Churned stores: transitions to 'cancelled' within period ---
  let churnedStores = 0;
  for (const transition of transitions) {
    if (
      transition.new_status === 'cancelled' &&
      isWithinPeriod(transition.timestamp, periodFrom, periodTo)
    ) {
      churnedStores++;
    }
  }

  // Only plans that stores pay for now, in catalog order
  const revenueByPlan: AnalyticsResult['revenue_by_plan'] = [];
  for (const planId of PLAN_IDS) {
    const revenue = revenueByPlanMap.get(planId);
    if (revenue == null) continue;
    revenueByPlan.push({ plan_id: planId, plan_name: planId, revenue: formatMoney(revenue) });
  }

  return {
    mrr: formatMoney(mrrTotal),
    active_count: activeCount,
    past_due_count: pastDueCount,
    cancelled_count: cancelledCount,
    new_stores: newStores,
    churned_stores: churnedStores,
    revenue_by_plan: revenueByPlan,
  };
}
