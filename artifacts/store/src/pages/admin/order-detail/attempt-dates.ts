// #496: the next delivery day is today or up to 30 days ahead, counted in Baku time as the database does.
const DAY_MS = 24 * 60 * 60 * 1000;

function bakuDate(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Baku", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function nextDateBounds(now: Date = new Date()): { min: string; max: string } {
  return { min: bakuDate(now), max: bakuDate(new Date(now.getTime() + 30 * DAY_MS)) };
}

export const ATTEMPT_REASONS = ["not_home", "no_answer", "wrong_address", "customer_rescheduled", "other"] as const;
export type AttemptReason = (typeof ATTEMPT_REASONS)[number];

export interface AttemptBody {
  reason: AttemptReason;
  note?: string;
  next_delivery_date?: string;
}
