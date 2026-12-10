import { config } from "./config";
/** Seller free-trial helpers (design note seller-trial-tracking). Pure, no I/O. */

export const DEFAULT_TRIAL_DAYS = 14;
const MS_PER_DAY = 86_400_000;

/** Trial length from env `TRIAL_DAYS`: an integer 0-365, otherwise the default. */
export function trialDays(raw: string | undefined = config.trialDays): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_TRIAL_DAYS;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 365 ? n : DEFAULT_TRIAL_DAYS;
}

export function trialEndsAt(now: Date, days: number = trialDays()): Date {
  return new Date(now.getTime() + days * MS_PER_DAY);
}

export type TrialState = "none" | "active" | "expired";

export interface TrialInfo {
  trial_ends_at: string | null;
  trial_expired_at: string | null;
  days_left: number | null;
  state: TrialState;
}

export function trialInfo(
  row: { trial_ends_at: string | null; trial_expired_at: string | null },
  now: Date,
): TrialInfo {
  if (!row.trial_ends_at) {
    return { trial_ends_at: null, trial_expired_at: row.trial_expired_at, days_left: null, state: "none" };
  }
  const msLeft = new Date(row.trial_ends_at).getTime() - now.getTime();
  const expired = msLeft <= 0;
  return {
    trial_ends_at: row.trial_ends_at,
    trial_expired_at: row.trial_expired_at,
    days_left: expired ? 0 : Math.ceil(msLeft / MS_PER_DAY),
    state: expired ? "expired" : "active",
  };
}
