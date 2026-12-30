import type { StoreDb } from "./store-db";

export async function debtsOf(admin: StoreDb, customerId: string | null) {
  return admin.rpc("counter_customer_debts", { p_store_id: admin.storeId, p_customer_id: customerId ?? undefined });
}

/** Who owes, oldest debt first, with the store's open debt and cap (GET /admin/counter/debts and /admin/today). */
export async function loadOpenDebts(admin: StoreDb) {
  const [debts, settings] = await Promise.all([
    debtsOf(admin, null),
    admin.rpc("counter_settings_effective", { p_store_id: admin.storeId }),
  ]);
  const error = debts.error ?? settings.error;
  if (error) return { data: null, error };
  // Rules §6: the debts page lists who owes, oldest debt first.
  const items = (debts.data ?? []).filter((c) => c.balance > 0)
    .sort((a, b) => String(a.owed_since).localeCompare(String(b.owed_since)));
  const open = items.reduce((s, c) => s + Math.round(c.balance * 100), 0) / 100;
  const st = settings.data;
  return {
    data: { items, open_debt: open, cap_enabled: st?.debt_cap_enabled ?? true, cap_amount: st?.debt_cap_amount ?? 1000 },
    error: null,
  };
}
