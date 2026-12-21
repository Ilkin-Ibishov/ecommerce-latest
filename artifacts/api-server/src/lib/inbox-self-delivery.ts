import type { DbHandle } from "./store-db";
import type { RawInboxEvent } from "./inbox";

/**
 * #494 (E-09): the store's last courier left while own-courier orders waited, so self-delivery turned on by itself.
 * The database writes an audit_log row (self_delivery_auto_on) with how many orders were waiting; the owner sees it.
 */
export async function fetchSelfDeliveryEvents(admin: DbHandle, since: string): Promise<RawInboxEvent[]> {
  const { data, error } = await admin
    .from("audit_log")
    .select("id, created_at, changes")
    .eq("action", "self_delivery_auto_on")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => {
    const changes = (row.changes ?? {}) as { waiting_orders?: unknown };
    const waiting = Number(changes.waiting_orders);
    return {
      id: `self-delivery-${row.id}`,
      kind: "self_delivery_on" as const,
      time: row.created_at,
      actor_id: null,
      actor_name: null,
      unread: false,
      units: Number.isFinite(waiting) ? waiting : null,
      link: "/admin/orders",
    };
  });
}
