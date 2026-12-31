import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { toAmount } from "@/lib/format-money";

// A till customer with the debt figures counter_customer_debts returns (S6 design note §3).
export interface TillCustomer {
  customer_id: string;
  name: string;
  phone: string;
  own_limit: number | null;
  effective_limit: number;
  debt_total: number;
  paid_total: number;
  balance: number;
  owed_since: string | null;
  overdue: boolean;
  last_sale_at: string | null;
}

/** Over the limit that applies to them (Pul audit B4). A 0 limit means every debt sale waits for the owner, so it never flags. */
export function isOverLimit(c: Pick<TillCustomer, "balance" | "effective_limit">): boolean {
  return c.effective_limit > 0 && c.balance > c.effective_limit;
}

/** Whole days since the debt started, for "8 gündür" (an owner wants the age of a debt, not its minute). */
export function debtDays(owedSince: string | null, now: number = Date.now()): number | null {
  if (!owedSince) return null;
  const at = Date.parse(owedSince);
  return Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 86_400_000)) : null;
}

export async function searchTillCustomers(q: string): Promise<TillCustomer[]> {
  const res = await adminFetch(apiUrl(`/admin/counter/customers?q=${encodeURIComponent(q)}`));
  if (!res.ok) throw new Error(String(res.status));
  const data = (await res.json()) as { items?: TillCustomer[] };
  return data.items ?? [];
}

/** Adds a customer; resolves to the new row, or to the error name the API sent (e.g. customer_phone_taken). */
export async function createTillCustomer(name: string, phone: string): Promise<TillCustomer | { error: string }> {
  const res = await adminFetch(apiUrl("/admin/counter/customers"), { method: "POST", body: JSON.stringify({ name, phone }) });
  const data = (await res.json().catch(() => ({}))) as TillCustomer & { error?: string };
  if (!res.ok) return { error: data.error ?? "error" };
  return data;
}

/** True when putting `amount` more on this customer goes past the limit the owner set (a seller's sale is then held). */
export function overLimit(c: TillCustomer, amount: number): boolean {
  return Math.round((c.balance + amount) * 100) > Math.round(c.effective_limit * 100);
}

/** The store's open customer debt and its cap (GET /admin/counter/debts), for the till's cap warning (rules §5). */
export interface StoreDebtCap {
  open_debt: number;
  cap_enabled: boolean;
  cap_amount: number;
}

/** A money field as a number, or null when it is missing or not a plain decimal (toAmount refuses "", "x", 1e3). */
const moneyOrNull = (v: unknown): number | null => (typeof v === "number" || typeof v === "string" ? toAmount(v) : null);

/** The cap as the API sent it, or null when a field is missing: the till then warns about no cap, never a made-up one (#891, #910). */
export function parseStoreDebtCap(d: unknown): StoreDebtCap | null {
  const rec = (d ?? {}) as Record<string, unknown>;
  const openDebt = moneyOrNull(rec.open_debt);
  const capAmount = moneyOrNull(rec.cap_amount);
  if (typeof rec.cap_enabled !== "boolean" || openDebt === null || capAmount === null) return null;
  return { open_debt: openDebt, cap_enabled: rec.cap_enabled, cap_amount: capAmount };
}

export async function fetchStoreDebtCap(): Promise<StoreDebtCap | null> {
  const res = await adminFetch(apiUrl("/admin/counter/debts"));
  if (!res.ok) return null;
  return parseStoreDebtCap(await res.json().catch(() => null));
}

/** True when `amount` more debt takes the store's open debt past the cap (a seller's sale is then held; the owner is warned). */
export function overCap(cap: StoreDebtCap | null, amount: number): boolean {
  if (!cap || !cap.cap_enabled || amount <= 0) return false;
  return Math.round((cap.open_debt + amount) * 100) > Math.round(cap.cap_amount * 100);
}
