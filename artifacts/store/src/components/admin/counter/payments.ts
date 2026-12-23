// How the till turns the seller's payment choice into the legs it sends (S6 design note §2, §5).
// Money is worked in whole qəpik so 0.1 + 0.2 never fails the "sum equals total" check.

export type LegMethod = "cash" | "card" | "installment" | "card_to_card" | "debt";
export type PaymentChoice = LegMethod | "split";
export const LEG_METHODS: readonly LegMethod[] = ["cash", "card", "installment", "card_to_card", "debt"];
export const PAYMENT_CHOICES: readonly PaymentChoice[] = [...LEG_METHODS, "split"];
export type SplitAmounts = Partial<Record<LegMethod, string>>;

export interface PaymentLeg { method: LegMethod; amount: number; channel_id?: string }
export type PaymentProblem =
  | "split_bad_amount"
  | "split_one_leg"
  | "split_sum"
  | "customer_required"
  | "terminal_required"
  | "plan_required"
  | "installment_ineligible"
  | "quote_loading"
  | "quote_error"
  | null;

const MONEY = /^\d+(?:[.,]\d{1,2})?$/;

/** A typed amount as qəpik, or null when it is not a non-negative amount with at most two decimals. */
export function toCents(text: string | undefined): number | null {
  const v = (text ?? "").trim();
  if (v === "") return 0;
  if (!MONEY.test(v)) return null;
  return Math.round(Number(v.replace(",", ".")) * 100);
}

const totalCents = (total: number) => Math.round(total * 100);

export const SPLIT_METHODS: readonly LegMethod[] = ["cash", "card", "card_to_card", "debt"];

/** What is still to be shared out in a split (negative when the legs pass the total). */
export function splitRemaining(total: number, split: SplitAmounts): number {
  let sum = 0;
  for (const m of SPLIT_METHODS) sum += toCents(split[m]) ?? 0;
  return (totalCents(total) - sum) / 100;
}

/** True when the choice puts any part of the sale on debt, so the till must name a customer. */
export function usesDebt(choice: PaymentChoice, split: SplitAmounts): boolean {
  if (choice === "debt") return true;
  return choice === "split" && (toCents(split.debt) ?? 0) > 0;
}

/** The legs to send, or the first reason the choice cannot be sent yet. */
export function buildPayments(
  choice: PaymentChoice, total: number, split: SplitAmounts, hasCustomer: boolean,
): { legs: PaymentLeg[]; problem: PaymentProblem } {
  if (usesDebt(choice, split) && !hasCustomer) return { legs: [], problem: "customer_required" };
  if (choice !== "split") return { legs: [{ method: choice, amount: totalCents(total) / 100 }], problem: null };
  const legs: PaymentLeg[] = [];
  for (const m of SPLIT_METHODS) {
    const cents = toCents(split[m]);
    if (cents === null) return { legs: [], problem: "split_bad_amount" };
    if (cents > 0) legs.push({ method: m, amount: cents / 100 });
  }
  if (legs.length < 2) return { legs: [], problem: "split_one_leg" };
  if (legs.reduce((s, l) => s + Math.round(l.amount * 100), 0) !== totalCents(total)) return { legs: [], problem: "split_sum" };
  return { legs, problem: null };
}

/** The cash the seller should count into the drawer for this choice (0 when none). */
export function cashToTake(choice: PaymentChoice, total: number, split: SplitAmounts): number {
  if (choice === "cash") return total;
  if (choice === "split") return (toCents(split.cash) ?? 0) / 100;
  return 0;
}
