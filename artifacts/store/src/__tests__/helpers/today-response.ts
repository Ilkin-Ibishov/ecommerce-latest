/** A GET /admin/today answer for tests: an empty shop seen by the owner, with any section replaced. */
export function todayResponse(sections: Record<string, unknown> = {}) {
  return {
    summary: { kpis: { pendingCurrent: 0 }, recentOrders: [] },
    signals: { low_stock_count: 0, out_of_stock_count: 0, dead_stock_count: 0, reorder_suggestions_count: 0, low_stock: [] },
    agedHolds: { items: [], total: 0, hours: 48 },
    sales: { today: daySummary(0), yesterday: daySummary(0) },
    moneyPlaces: { cashBox: null, bank: null, couriers: { held: [] }, debts: { items: [], open_debt: 0 } },
    onboarding: { data: { done: true, steps: [] } },
    errors: [] as string[],
    ...sections,
  };
}

export function daySummary(revenue: number) {
  return { revenue, till: { sales: 0 }, online: { orders: 0 } };
}
