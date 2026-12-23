import { apiUrl } from "@/lib/api";
import { adminJson, AdminApiError } from "@/lib/admin-fetch";
import type { TranslationKey } from "@/lib/i18n/messages";

// S7 cash box (docs/archive/design-notes/s7-till-close.md §4-5): the shapes the cash routes return and the one way to call them.

/** Notes and coins in AZN, largest first; the keys the database takes (cash_count_amount). */
export const DENOMINATIONS = ["200", "100", "50", "20", "10", "5", "1", "0.50", "0.20", "0.10", "0.05", "0.03", "0.01"] as const;
export type Denomination = (typeof DENOMINATIONS)[number];
export type CountDraft = Partial<Record<Denomination, string>>;

export interface CashCount {
  id: string;
  counted_amount: number;
  expected_amount: number;
  difference: number;
  created_at: string;
}

export interface CashBoxState {
  started: boolean;
  role: "admin" | "staff";
  period_close_id?: string;
  since?: string;
  my_counts?: CashCount[];
  // The owner's view only: a seller's count stays blind (rules §6).
  expected?: number;
  opening?: number;
  period?: Partial<Record<PeriodKey, number>>;
  closes_waiting?: number;
  handovers_waiting?: number;
}

/** The parts of expected cash (cash_box_totals), in the order the owner reads them. */
export const PERIOD_KEYS = {
  sales_cash: "Admin.Cash.periodSalesCash",
  debt_repaid_cash: "Admin.Cash.periodDebtRepaid",
  deposits_cash: "Admin.Cash.periodDeposits",
  courier_cash: "Admin.Cash.periodCourierCash",
  pickup_cash: "Admin.Cash.periodPickupCash",
  top_up: "Admin.Cash.periodTopUp",
  owner_take_out: "Admin.Cash.periodOwnerTakeOut",
  deposit_refund: "Admin.Cash.periodDepositRefund",
  return_refund_cash: "Admin.Cash.periodReturnRefunds",
  expense: "Admin.Cash.periodExpense",
} as const satisfies Record<string, TranslationKey>;
export type PeriodKey = keyof typeof PERIOD_KEYS;

export interface CashPerson { id: string; full_name: string | null; role: string }

/** Whole counts per denomination; empty or bad cells are left out (the database refuses anything but whole numbers). */
export function countsOf(draft: CountDraft): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of DENOMINATIONS) {
    const n = Number(draft[d] ?? "");
    if (draft[d] && Number.isInteger(n) && n > 0) out[d] = n;
  }
  return out;
}

export function countTotal(draft: CountDraft): number {
  const counts = countsOf(draft);
  const cents = DENOMINATIONS.reduce((sum, d) => sum + Math.round(Number(d) * 100) * (counts[d] ?? 0), 0);
  return cents / 100;
}

/** True when every filled cell is a whole number up to 100000 (the database's own limit). */
export function countIsValid(draft: CountDraft): boolean {
  return DENOMINATIONS.every((d) => {
    const v = draft[d];
    return !v || (/^\d+$/.test(v) && Number(v) <= 100000);
  });
}

/**
 * A WhatsApp link that opens a chat for a phone number (optionally prefilled with `text`), or null when the
 * phone cannot be read. Azerbaijani numbers come as +994…, 994…, 0… or the bare 9 digits.
 */
export function whatsappLink(phone: string | null | undefined, text = ""): string | null {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `994${digits.slice(1)}`;
  else if (digits.length === 9) digits = `994${digits}`;
  if (digits.length < 11 || digits.length > 15) return null;
  const base = `https://wa.me/${digits}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/** A fresh key for a write that may be resent (a lost answer never records it twice). */
export const newClientKey = () => crypto.randomUUID();

const ERROR_KEYS: Record<string, TranslationKey> = {
  ST120: "Admin.Cash.errNotAllowed",
  ST121: "Admin.Cash.errBoxState",
  ST122: "Admin.Cash.errBadCount",
  ST123: "Admin.Cash.errCountAgain",
  ST124: "Admin.Cash.errReason",
  ST125: "Admin.Cash.errKept",
  ST126: "Admin.Cash.errTakenBy",
  ST127: "Admin.Cash.errApproval",
  ST128: "Admin.Cash.errClosedMeanwhile",
  ST129: "Admin.Cash.errMovement",
  ST140: "Admin.Cash.errNotReversible",
  ST141: "Admin.Cash.errHandover",
  ST142: "Admin.Cash.errHandoverChange",
  ST143: "Admin.Cash.errWriteOff",
  // S8 money page.
  ST170: "Admin.Money.errNotAllowed",
  ST171: "Admin.Money.errExpense",
  ST172: "Admin.Money.errNotReversible",
  ST173: "Admin.Money.errBankState",
  ST174: "Admin.Money.errMovement",
  ST175: "Admin.Money.errPayout",
  ST176: "Admin.Money.errCheck",
  ST177: "Admin.Money.errRate",
  ST178: "Admin.Money.errPeriod",
  // #407 bank commission channels.
  ST206: "Admin.Money.errChannelRequired",
  ST207: "Admin.Money.errInstallmentNotEligible",
  ST208: "Admin.Money.errPaymentChannel",
  RB002: "Admin.Money.errNotAllowed",
};

/** The dictionary key for a failed cash call: the database code's message, else the general error. */
export function cashErrorKey(e: unknown): TranslationKey {
  if (e instanceof AdminApiError) {
    if (e.code && ERROR_KEYS[e.code]) return ERROR_KEYS[e.code];
    if (e.status === 403) return "Admin.Cash.errNotAllowed";
  }
  return "Admin.Common.error";
}

export function cashGet<T>(path: string, init?: RequestInit): Promise<T> {
  return adminJson<T>(apiUrl(path), init);
}

export function cashPost<T = Record<string, unknown>>(path: string, body: object = {}): Promise<T> {
  return adminJson<T>(apiUrl(path), { method: "POST", body: JSON.stringify(body) });
}
