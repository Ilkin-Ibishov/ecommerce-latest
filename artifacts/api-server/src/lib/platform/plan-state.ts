/**
 * Where a store stands with its plan, worked out when a request runs (bible §7: no scheduler pauses a store).
 * Pure: no I/O. Design note s15-plans-and-trial §3. The database reads the plan in force the same way
 * (confirm_plan_invoice): the highest plan whose paid period covers the moment.
 */
import { PLANS, TRIAL_LIMITS, planRank, isPlanId, type PlanId, type PlanLimits, type BillingInterval } from "./plan-catalog";

const MS_PER_DAY = 86_400_000;
/** After "I paid" the store stays open this long while the platform owner checks the transfer (bible §7). */
export const CLAIM_GRACE_DAYS = 3;

export type InvoiceStatus = "open" | "claimed" | "paid" | "void" | "rejected";

export interface PlanInvoiceRow {
  id: string;
  plan: string;
  billing_interval: string;
  amount: number | string;
  status: string;
  claimed_at: string | null;
  decided_at: string | null;
  period_start: string | null;
  period_end: string | null;
  created_at: string;
}

export interface StorePlanRow {
  trial_ends_at: string | null;
}

export type PlanStateName = "none" | "trial" | "paid" | "awaiting_confirmation" | "paused";
export type PauseReason = "trial_ended" | "payment_not_found" | "plan_ended";

export interface PendingInvoice {
  id: string;
  plan: PlanId;
  billing_interval: BillingInterval;
  amount: number;
  status: "open" | "claimed";
  claimed_at: string | null;
  /** When the store pauses if the transfer is not confirmed; null until "I paid". */
  claim_deadline: string | null;
  created_at: string;
}

export interface PlanState {
  state: PlanStateName;
  pause_reason: PauseReason | null;
  /** The plan in force now (paid); null during the trial, while waiting, when paused or with no plan. */
  plan: PlanId | null;
  /** End of the last paid period, null when nothing was ever paid. */
  paid_until: string | null;
  trial_ends_at: string | null;
  trial_days_left: number | null;
  /** Limits in force now; null means no limits (stores made before plans existed). */
  limits: PlanLimits | null;
  own_domain: { allowed: boolean; until: string | null };
  pending_invoice: PendingInvoice | null;
}

const t = (iso: string | null): number => (iso ? new Date(iso).getTime() : NaN);

function isPaid(r: PlanInvoiceRow): boolean {
  return r.status === "paid" && isPlanId(r.plan) && !!r.period_start && !!r.period_end;
}

/** The plan in force at `atMs`: the highest plan whose paid period covers it. */
export function planAt(rows: readonly PlanInvoiceRow[], atMs: number): PlanId | null {
  let best: PlanId | null = null;
  for (const r of rows) {
    if (!isPaid(r) || !(t(r.period_start) <= atMs && atMs < t(r.period_end))) continue;
    const p = r.plan as PlanId;
    if (!best || planRank(p) > planRank(best)) best = p;
  }
  return best;
}

/** End of the unbroken run of own-domain plans that covers `nowMs`, or null when none covers it. */
function ownDomainUntil(rows: readonly PlanInvoiceRow[], nowMs: number): number | null {
  const covering = rows.filter((r) => isPaid(r) && PLANS[r.plan as PlanId].ownDomain);
  let cursor = nowMs;
  let moved = true;
  while (moved) {
    moved = false;
    for (const r of covering) {
      if (t(r.period_start) <= cursor && cursor < t(r.period_end)) {
        cursor = t(r.period_end);
        moved = true;
      }
    }
  }
  return cursor > nowMs ? cursor : null;
}

/**
 * When the store pauses if the claimed transfer is not confirmed. The grace runs once per unpaid stretch: it starts
 * at the first "I paid" since the last confirmed payment (or at the end of the paid time, if that is later), so
 * claiming again after a rejection does not give three more days (audit finding 5).
 */
function claimDeadline(rows: readonly PlanInvoiceRow[], coveredUntilMs: number): number | null {
  const lastConfirmed = Math.max(-Infinity, ...rows.filter(isPaid).map((r) => t(r.decided_at)).filter(Number.isFinite));
  const claims = rows.map((r) => t(r.claimed_at)).filter((c) => Number.isFinite(c) && c >= lastConfirmed);
  if (!claims.length) return null;
  return Math.max(Math.min(...claims), coveredUntilMs) + CLAIM_GRACE_DAYS * MS_PER_DAY;
}

function pendingOf(rows: readonly PlanInvoiceRow[], coveredUntilMs: number): PendingInvoice | null {
  const r = [...rows]
    .filter((x) => (x.status === "open" || x.status === "claimed") && isPlanId(x.plan))
    .sort((a, b) => t(b.created_at) - t(a.created_at))[0];
  if (!r) return null;
  const deadline = r.status === "claimed" && r.claimed_at ? claimDeadline(rows, coveredUntilMs) : null;
  return {
    id: r.id,
    plan: r.plan as PlanId,
    billing_interval: r.billing_interval === "yearly" ? "yearly" : "monthly",
    amount: Number(r.amount),
    status: r.status as "open" | "claimed",
    claimed_at: r.claimed_at,
    claim_deadline: deadline === null ? null : new Date(deadline).toISOString(),
    created_at: r.created_at,
  };
}

export function planState(store: StorePlanRow, rows: readonly PlanInvoiceRow[], now: Date): PlanState {
  const nowMs = now.getTime();
  const plan = planAt(rows, nowMs);
  const paidEnds = rows.filter(isPaid).map((r) => t(r.period_end));
  const paidUntil = paidEnds.length ? new Date(Math.max(...paidEnds)).toISOString() : null;
  const trialMs = t(store.trial_ends_at);
  const coveredUntil = Math.max(paidEnds.length ? Math.max(...paidEnds) : -Infinity, Number.isFinite(trialMs) ? trialMs : -Infinity);
  const pending = pendingOf(rows, coveredUntil);
  const trialActive = Number.isFinite(trialMs) && nowMs < trialMs;
  const domainUntil = plan && PLANS[plan].ownDomain ? ownDomainUntil(rows, nowMs) : null;

  const base = {
    plan,
    paid_until: paidUntil,
    trial_ends_at: store.trial_ends_at,
    trial_days_left: store.trial_ends_at ? (trialActive ? Math.ceil((trialMs - nowMs) / MS_PER_DAY) : 0) : null,
    own_domain: { allowed: domainUntil !== null, until: domainUntil ? new Date(domainUntil).toISOString() : null },
    pending_invoice: pending,
  };

  if (plan) return { ...base, state: "paid", pause_reason: null, limits: PLANS[plan].limits };
  if (trialActive) return { ...base, state: "trial", pause_reason: null, limits: TRIAL_LIMITS };
  if (pending?.claim_deadline && nowMs < t(pending.claim_deadline)) {
    return { ...base, state: "awaiting_confirmation", pause_reason: null, limits: PLANS[pending.plan].limits };
  }
  if (!store.trial_ends_at && paidEnds.length === 0) {
    // Stores made before plans existed keep every feature and an own domain they already have (decision 10),
    // until they pay for a plan. Choosing a plan, a rejected transfer or a voided invoice does not end that
    // (audit finding 1). Adding a new own domain still needs Pro (routes/admin/domain.ts).
    return { ...base, state: "none", pause_reason: null, limits: null, own_domain: { allowed: true, until: null } };
  }

  const latestDecided = [...rows]
    .filter((r) => r.status === "rejected" || r.status === "paid")
    .sort((a, b) => t(b.decided_at) - t(a.decided_at))[0];
  const claimLapsed = pending?.status === "claimed";
  const reason: PauseReason = claimLapsed || latestDecided?.status === "rejected"
    ? "payment_not_found"
    : paidUntil ? "plan_ended" : "trial_ended";
  const lastPlan = [...rows].filter(isPaid).sort((a, b) => t(b.period_end) - t(a.period_end))[0];
  return {
    ...base,
    state: "paused",
    pause_reason: reason,
    limits: lastPlan ? PLANS[lastPlan.plan as PlanId].limits : TRIAL_LIMITS,
  };
}

export const isPaused = (s: Pick<PlanState, "state">): boolean => s.state === "paused";

/**
 * End of the latest own-domain (Pro) period that has started by `now`, or null when none has. A Pro period queued
 * for later does not keep the domain through a lower plan's month before it (audit finding 4).
 */
export function lastOwnDomainEnd(rows: readonly PlanInvoiceRow[], now: Date): string | null {
  const nowMs = now.getTime();
  const ends = rows
    .filter((r) => isPaid(r) && PLANS[r.plan as PlanId].ownDomain && t(r.period_start) <= nowMs)
    .map((r) => t(r.period_end));
  return ends.length ? new Date(Math.max(...ends)).toISOString() : null;
}
