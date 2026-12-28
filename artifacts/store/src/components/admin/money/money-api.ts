import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import type { TranslationKey } from "@/lib/i18n/messages";

// S8 money page (docs/archive/tasks/s8-money-page.md): the shapes the money, expense and bank routes return and the dictionary
// keys for their names. Writes go through cashPost and useCashAction, so a database code shows its own message.

/** Every expense key a saved row may hold, with its name. #613: in the order the owner chose; `packaging` is retired
 * (old rows keep it and still show its name) and is not offered for a new expense, see EXPENSE_CHOICES. */
export const EXPENSE_CATEGORIES = {
  rent: "Admin.Money.catRent",
  utilities: "Admin.Money.catUtilities",
  office: "Admin.Money.catOffice",
  salary: "Admin.Money.catSalary",
  salary_advance: "Admin.Money.catSalaryAdvance",
  courier: "Admin.Money.catCourier",
  transport: "Admin.Money.catTransport",
  marketing: "Admin.Money.catMarketing",
  tax: "Admin.Money.catTax",
  other: "Admin.Money.catOther",
  packaging: "Admin.Money.catPackaging",
} as const satisfies Record<string, TranslationKey>;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
/** The reasons a new expense may use (#613, same list as record_expense): the till, the Kassa page and the money page. */
export const EXPENSE_CHOICES = Object.keys(EXPENSE_CATEGORIES).filter((c) => c !== "packaging") as Exclude<ExpenseCategory, "packaging">[];

export const MONEY_IN_KEYS = {
  cash: "Admin.Money.inCash",
  card: "Admin.Money.inCard",
  card_to_card: "Admin.Money.inCardToCard",
  debt: "Admin.Money.inDebt",
  bank_transfer: "Admin.Money.inBankTransfer",
} as const satisfies Record<string, TranslationKey>;

/** Money given back on returns, by method; a debt refund is taken off the customer's debt and a write_off one off a
 * written-off debt (#807): neither is paid out. */
export const REFUND_KEYS = {
  cash: "Admin.Money.inCash",
  card: "Admin.Money.inCard",
  card_to_card: "Admin.Money.inCardToCard",
  debt: "Admin.Money.refundDebt",
  write_off: "Admin.Money.refundWriteOff",
} as const satisfies Record<string, TranslationKey>;

export const CHECK_REASONS = {
  in_transit: "Admin.Money.reasonInTransit",
  commission_difference: "Admin.Money.reasonCommission",
  unrecorded_expense: "Admin.Money.reasonExpense",
  unknown: "Admin.Money.reasonUnknown",
} as const satisfies Record<string, TranslationKey>;
export type CheckReason = keyof typeof CHECK_REASONS;

export interface MoneySummary {
  revenue: number;
  cogs: number;
  gross_profit: number;
  till: { sales: number; revenue: number; cogs: number };
  online: { orders: number; goods: number; delivery_fees: number; cogs: number };
  returns: { returns: number; goods: number; delivery_fees: number; cogs_back: number };
  refunds: Record<string, number>;
  expenses: Partial<Record<ExpenseCategory, number>>;
  expenses_total: number;
  commission_actual: number;
  commission_estimated: number;
  /** #782 (§5): customer debt the owner wrote off in the period; already taken off net_profit. */
  debt_written_off?: number;
  net_profit: number;
  lines_without_cost: number;
  money_in: Record<string, number>;
  money_in_by_day: MoneyInDay[];
}

export interface MoneyInDay { day: string; by_method: Partial<Record<string, number>> }

export const CARD_SOURCES = ["till", "courier", "pickup", "deposit", "debt_repayment", "return_refund"] as const;
export interface CardDay {
  day: string; card_total: number; received_card: number; remaining: number; paid: boolean;
  estimated_commission: number | null;
  by_source: Partial<Record<(typeof CARD_SOURCES)[number], number>>;
}

export interface BankState {
  started: boolean;
  commission_pct: number;
  first_card_day?: string;
  last_check_at?: string;
  last_check_kind?: "start" | "check";
  last_check_balance?: number;
  expected_in_bank?: number;
  in_transit?: number;
  in_transit_commission?: number;
  expected_total?: number;
  card_days?: CardDay[];
}

export interface ExpenseRow {
  id: string; category: ExpenseCategory; amount: number; paid_from: "cash" | "bank"; spent_on: string; note: string;
  reversed: boolean;
}
export interface PayoutRow {
  id: string; days: string[]; card_amount: number; received_amount: number; commission: number; created_at: string;
  reversed: boolean;
}
export interface MovementRow {
  id: string; kind: "transfer_in" | "transfer_out"; amount: number; reason: string; created_at: string; reversed: boolean;
}
export interface CheckRow {
  id: string; kind: "start" | "check"; actual_balance: number; expected_balance: number; difference: number;
  reason: CheckReason | null; note: string | null; created_at: string;
}
export interface MoneyActivity { expenses: ExpenseRow[]; payouts: PayoutRow[]; movements: MovementRow[]; checks: CheckRow[] }

/** Today in the shop's business day (Asia/Baku), as YYYY-MM-DD. */
export function bakuToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Baku" }).format(now);
}

/** The last n days ending today, in Baku (n = 1 is today). */
export function lastDays(n: number, now: Date = new Date()): { from: string; to: string } {
  const to = bakuToday(now);
  const from = new Date(`${to}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - (n - 1));
  return { from: from.toISOString().slice(0, 10), to };
}

/** This month so far: from the 1st to today, in Baku. */
export function monthSoFar(now: Date = new Date()): { from: string; to: string } {
  const to = bakuToday(now);
  return { from: `${to.slice(0, 8)}01`, to };
}

export function moneyPut<T = Record<string, unknown>>(path: string, body: object): Promise<T> {
  return adminJson<T>(apiUrl(path), { method: "PUT", body: JSON.stringify(body) });
}

/** The same days of last month as monthSoFar (Pul v2 "Bu ay"): the 1st to today's day, cut at last month's end. */
export function sameDaysLastMonth(now: Date = new Date()): { from: string; to: string } {
  const today = bakuToday(now);
  const [y, m, d] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 2, 1));
  const lastDay = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const ym = first.toISOString().slice(0, 8);
  return { from: `${ym}01`, to: `${ym}${String(Math.min(d, lastDay)).padStart(2, "0")}` };
}
