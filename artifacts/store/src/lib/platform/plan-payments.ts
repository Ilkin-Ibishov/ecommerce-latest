/**
 * Plan payments to check (design note platform-plan-payments): the shops' plan invoices that wait for the
 * platform owner. Pure helpers, so the order and the error texts are unit-tested without a page.
 */
import { platformFetch } from "./fetch";

export interface PendingPlanInvoice {
  id: string;
  store_id: string;
  plan: string;
  billing_interval: "monthly" | "yearly";
  amount: number | string;
  currency: string;
  status: "open" | "claimed";
  claimed_at: string | null;
  created_at: string;
  stores?: { slug: string } | null;
  store_name?: string | null;
}

export interface ConfirmedPlanInvoice {
  id: string;
  plan: string;
  period_start: string | null;
  period_end: string | null;
}

const time = (iso: string | null): number => (iso ? new Date(iso).getTime() : 0);

/**
 * Claimed ("I paid") first, the longest waiting on top, because its 3-day grace is running;
 * then open invoices (a plan chosen, no "I paid" yet), the newest on top.
 */
export function orderPending(claimed: PendingPlanInvoice[], open: PendingPlanInvoice[]): PendingPlanInvoice[] {
  const c = [...claimed].sort((a, b) => time(a.claimed_at) - time(b.claimed_at));
  const o = [...open].sort((a, b) => time(b.created_at) - time(a.created_at));
  return [...c, ...o];
}

/** Reject is offered only after "I paid": rejecting an invoice the shop never claimed means nothing. */
export const canReject = (inv: PendingPlanInvoice): boolean => inv.status === "claimed";

export type ActionError = "already_decided" | "not_found" | "forbidden" | "failed";

export function actionErrorOf(status: number): ActionError {
  if (status === 409) return "already_decided";
  if (status === 404) return "not_found";
  if (status === 401 || status === 403) return "forbidden";
  return "failed";
}

async function list(status: "claimed" | "open"): Promise<PendingPlanInvoice[]> {
  const res = await platformFetch(`/platform/plan-invoices?status=${status}`);
  if (!res.ok) throw new Error(actionErrorOf(res.status));
  const json = (await res.json()) as { data?: PendingPlanInvoice[] };
  return json.data ?? [];
}

export async function loadPending(): Promise<PendingPlanInvoice[]> {
  const [claimed, open] = await Promise.all([list("claimed"), list("open")]);
  return orderPending(claimed, open);
}

export type DecisionResult =
  | { ok: true; invoice: ConfirmedPlanInvoice }
  | { ok: false; error: ActionError };

export async function decide(id: string, action: "confirm" | "reject"): Promise<DecisionResult> {
  try {
    const res = await platformFetch(`/platform/plan-invoices/${encodeURIComponent(id)}/${action}`, { method: "POST" });
    if (!res.ok) return { ok: false, error: actionErrorOf(res.status) };
    const json = (await res.json()) as { data: ConfirmedPlanInvoice };
    return { ok: true, invoice: json.data };
  } catch {
    return { ok: false, error: "failed" };
  }
}
