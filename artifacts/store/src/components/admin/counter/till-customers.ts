import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";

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
