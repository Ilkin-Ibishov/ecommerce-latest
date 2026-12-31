import type { StoreDb } from "./store-db";

/** The store's debt cap did not come back from counter_settings_effective (#891): a broken read, never a 0 or a default. */
export class DebtCapMissingError extends Error {
  readonly code = "debt_cap_missing";
  constructor() {
    super("counter_settings_effective returned no debt cap for this store");
    this.name = "DebtCapMissingError";
  }
}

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
  // counter_settings_effective already fills the store's defaults (s6 counter settings), so a missing cap means the
  // read went wrong (another store's id reads nothing). A money limit is reported missing, never made up here (#891).
  const st = settings.data;
  if (st?.debt_cap_enabled == null || st.debt_cap_amount == null) {
    return { data: null, error: new DebtCapMissingError() };
  }
  return {
    data: { items, open_debt: open, cap_enabled: st.debt_cap_enabled, cap_amount: st.debt_cap_amount },
    error: null,
  };
}
