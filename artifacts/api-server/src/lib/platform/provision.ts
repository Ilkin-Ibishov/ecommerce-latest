/**
 * Store provisioning: turns a `provisioning` store (sign-up reservation) into an active one.
 * Design note multi-tenancy-t4-t5 §3. Each step reports whether it is already done from real state,
 * so a failed or repeated run resumes safely and needs no progress table.
 */
export const PROVISION_STEPS = ["seed", "domain", "owner", "register", "smoke", "activate"] as const;
export type ProvisionStep = (typeof PROVISION_STEPS)[number];

/** Steps that are safe before the T2/T3 isolation gates pass: they create no login and open no store. */
export const PRE_GATE_STEPS: readonly ProvisionStep[] = ["seed", "domain"];

export interface StepImpl {
  isDone(): Promise<boolean>;
  run(): Promise<void>;
}

export interface ProvisionResult {
  done: ProvisionStep[];
  skipped: ProvisionStep[];
  failed?: { step: ProvisionStep; error: string };
  /** Steps held back because activation is not enabled. */
  held: ProvisionStep[];
}

export async function runProvisioning(
  impls: Record<ProvisionStep, StepImpl>,
  opts: { activationEnabled: boolean },
): Promise<ProvisionResult> {
  const result: ProvisionResult = { done: [], skipped: [], held: [] };
  for (const step of PROVISION_STEPS) {
    if (!opts.activationEnabled && !PRE_GATE_STEPS.includes(step)) {
      result.held.push(step);
      continue;
    }
    try {
      if (await impls[step].isDone()) {
        result.skipped.push(step);
        continue;
      }
      await impls[step].run();
      result.done.push(step);
    } catch (e) {
      result.failed = { step, error: e instanceof Error ? e.message : String(e) };
      // Later steps depend on this one: hold them rather than skip past a failure.
      result.held.push(...PROVISION_STEPS.slice(PROVISION_STEPS.indexOf(step) + 1).filter((s) => !result.held.includes(s)));
      return result;
    }
  }
  return result;
}

export const DEFAULT_PAYMENT_METHODS = [
  { code: "cash", label: "Cash" },
  { code: "card", label: "Card" },
  { code: "card_to_card", label: "Kartdan karta" },
  { code: "debt", label: "Borc" },
  { code: "installment", label: "Taksit" },
  { code: "bank_transfer", label: "Bank Transfer" },
] as const;

/** Internal Auth email for a store owner: unique per store, so one phone can own several stores. */
export function ownerAuthEmail(phone: string, storeId: string): string {
  return `${phone.replace(/\D/g, "")}.${storeId}@phoneauth.internal`;
}
