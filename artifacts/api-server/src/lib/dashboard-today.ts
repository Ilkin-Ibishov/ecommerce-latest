import type { DbHandle } from "./store-db";

/** The Today screen: the newest orders and how many of the period's orders still wait. */
export async function loadTodayView(db: DbHandle, from: string, to: string) {
  const [recent, pending] = await Promise.all([
    db.from("orders")
      .select("id, order_number, status, total_azn, customer_name, customer_phone, created_at")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(10),
    db.from("orders").select("id", { count: "exact", head: true })
      .eq("status", "pending").gte("created_at", from).lte("created_at", to),
  ]);
  const error = recent.error ?? pending.error;
  if (error) return { data: null, error };
  return {
    data: {
      kpis: { pendingCurrent: pending.count ?? 0 },
      recentOrders: (recent.data ?? []).map((o) => ({ ...o, total_azn: Number(o.total_azn) })),
    },
    error: null,
  };
}
