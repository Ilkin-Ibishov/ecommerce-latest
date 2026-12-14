/**
 * Reads and writes for the S15 plan, own-domain and onboarding screens (docs/rules/07-plans-and-trial.md).
 * Shapes come from the API contract (lib/api-spec/openapi.yaml) through the generated client types.
 */
import type {
  OnboardingChecklist, OwnDomainCheck, OwnDomainState, StorePlanInvoice, StorePlanOverview,
  ChooseStorePlanRequestPlan, ChooseStorePlanRequestInterval,
} from "@workspace/api-client-react";
import { adminJson, AdminApiError } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";

export type PlanId = ChooseStorePlanRequestPlan;
export type Interval = ChooseStorePlanRequestInterval;

const get = async <T,>(path: string): Promise<T> => (await adminJson<{ data: T }>(apiUrl(path))).data;
const send = async <T,>(path: string, method: string, body?: unknown): Promise<T> =>
  (await adminJson<{ data: T }>(apiUrl(path), {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })).data;

export const loadPlan = () => get<StorePlanOverview>("/admin/plan");
export const choosePlan = (plan: PlanId, interval: Interval) =>
  send<{ invoice: StorePlanInvoice; bank_details: string | null }>("/admin/plan/choose", "POST", { plan, interval });
export const markInvoicePaid = (id: string) =>
  send<{ invoice: StorePlanInvoice }>(`/admin/plan/invoices/${encodeURIComponent(id)}/paid`, "POST");

export const loadDomain = () => get<OwnDomainState>("/admin/domain");
export const addDomain = (hostname: string) => send<OwnDomainState>("/admin/domain", "POST", { hostname });
export const checkDomain = () => send<OwnDomainCheck>("/admin/domain/check", "POST");
export const removeDomain = () => send<{ removed: string }>("/admin/domain", "DELETE");

export const loadOnboarding = () => get<OnboardingChecklist>("/admin/onboarding");

/** The API's error code ("over_new_limit", "hostname_taken" …) and body, when the request was refused. */
export function refusal(err: unknown): { code: string | null; body: Record<string, unknown> } {
  if (!(err instanceof AdminApiError)) return { code: null, body: {} };
  const body = (err.body && typeof err.body === "object" ? err.body : {}) as Record<string, unknown>;
  return { code: typeof body.error === "string" ? body.error : null, body };
}

/** Fills "{name}" placeholders in a message. */
export function fill(text: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), text);
}
