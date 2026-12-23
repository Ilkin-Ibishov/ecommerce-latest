import { formatAzn } from "@/lib/format-money";
import { getStoreId } from "@/lib/store-context";
import type { CartLine } from "./types";

export interface TillChannel {
  id: string;
  kind: "pos" | "installment";
  label: string;
  bank_name: string;
  term_months: number | null;
  pos_channel_id: string | null;
  active: boolean;
}

export interface InstallmentCardGroup {
  label: string;
  bank_name: string;
  plans: TillChannel[];
}

export interface InstallmentEligibility {
  eligibleCents: number;
  ineligibleCents: number;
  eligibleTitles: string[];
  ineligibleTitles: string[];
}

const storageKey = () => `satio:last-terminal:${getStoreId() || "default"}`;

/** U3: reads the last-used POS terminal id for this store on this device. */
export function loadLastTerminalId(): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(storageKey()) : null;
  } catch {
    return null;
  }
}

/** U3: remembers the last-used POS terminal id for this store on this device. */
export function saveLastTerminalId(id: string): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(storageKey(), id);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

/** Groups active installment plans linked to a given POS terminal by card label. */
export function groupInstallmentCards(plans: TillChannel[], posChannelId: string | null): InstallmentCardGroup[] {
  if (!posChannelId) return [];
  const byLabel = new Map<string, InstallmentCardGroup>();
  for (const plan of plans) {
    if (plan.kind !== "installment" || !plan.active || plan.pos_channel_id !== posChannelId) continue;
    const key = plan.label.trim().toLowerCase();
    const existing = byLabel.get(key);
    if (existing) existing.plans.push(plan);
    else byLabel.set(key, { label: plan.label, bank_name: plan.bank_name, plans: [plan] });
  }
  return [...byLabel.values()].map((g) => ({
    ...g,
    plans: [...g.plans].sort((a, b) => (a.term_months ?? 0) - (b.term_months ?? 0)),
  }));
}

/** BR-10: computes eligible vs ineligible cart totals (in qəpik) for a given installment term in months.
 *  `nets` from priceCounterSale are already net of line_discount and owner_discount, so no second subtraction happens. */
export function installmentEligibility(
  lines: CartLine[],
  nets: number[],
  termMonths: number,
): InstallmentEligibility {
  let eligibleCents = 0;
  let ineligibleCents = 0;
  const eligibleTitles: string[] = [];
  const ineligibleTitles: string[] = [];

  lines.forEach((line, idx) => {
    const netCents = Math.max(0, Math.round((nets[idx] ?? line.unit_price * line.quantity) * 100));
    const limit = line.installment_max_months ?? 0;
    if (limit >= termMonths) {
      eligibleCents += netCents;
      if (!eligibleTitles.includes(line.title)) eligibleTitles.push(line.title);
    } else {
      ineligibleCents += netCents;
      if (!ineligibleTitles.includes(line.title)) ineligibleTitles.push(line.title);
    }
  });

  return { eligibleCents, ineligibleCents, eligibleTitles, ineligibleTitles };
}

/** U4: builds the ready-to-say customer sentence for lines excluded from installment. */
export function buildCustomerSentence(
  t: (key: string) => string,
  ineligibleTitles: string[],
  remainingAzn: number,
): string {
  return t("Admin.Counter.installmentCustomerScript")
    .replace("{items}", ineligibleTitles.join(", "))
    .replace("{amount}", formatAzn(remainingAzn));
}

/** Returns a short human-readable payment method label for receipt lines (never includes commission %). */
export function formatReceiptPaymentLabel(
  payment: { method: string; channel_label?: string | null; term_months?: number | null; payment_channels?: { label?: string | null; term_months?: number | null } | null },
  methodLabels: Record<string, string>,
  monthsShort: string,
): string {
  const base = methodLabels[payment.method] ?? payment.method;
  const chLabel = payment.channel_label ?? payment.payment_channels?.label ?? null;
  const term = payment.term_months ?? payment.payment_channels?.term_months ?? null;
  if (payment.method === "installment" && chLabel && term) {
    return `${base} · ${chLabel} · ${term} ${monthsShort}`;
  }
  return base;
}
