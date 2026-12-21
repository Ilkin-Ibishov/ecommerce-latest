import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Permission } from "@workspace/common";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import type { InboxResponse } from "@/components/admin/notifications/types";
import type { NeedsYouKey } from "./modules";

/**
 * NAV-1: waiting-work counts for the red pills on modules and tabs, from the existing GET /admin/inbox
 * (needs_you). Every consumer shares one copy and one request; it refreshes on "admin-inbox-changed", the event
 * the bell count already listens to. A failed load keeps the last counts (pills are a hint, never a blocker).
 */
export type NeedsYouCounts = Partial<Record<NeedsYouKey, number>>;

/**
 * #541 (rbac-v1.md §10.3, S42): a waiting-work count shows to whoever holds any of its keys; the owner holds every
 * key. Same map as NEEDS_YOU_PERMISSIONS in the API (lib/inbox.ts); a store test keeps the two equal.
 */
export const NEEDS_YOU_PERMISSIONS: Readonly<Record<NeedsYouKey, readonly Permission[]>> = {
  counter_needs_owner: ["discounts.override"],
  orders_pending: ["orders.manage"],
  low_stock: ["stock.view"],
  holds_overdue: ["orders.view", "counter.view"],
  reviews_pending: ["reviews.moderate"],
};

/** Whether the user may see one needs-you item (an unknown key from a newer API: only the owner). */
export function seesNeedsYou(key: string, can: (p: Permission) => boolean, owner: boolean): boolean {
  const keys = (NEEDS_YOU_PERMISSIONS as Record<string, readonly Permission[] | undefined>)[key];
  return owner || (keys !== undefined && keys.some(can));
}

let counts: NeedsYouCounts = {};
let inflight: Promise<void> | null = null;
let users = 0;
const listeners = new Set<() => void>();

function refresh(): Promise<void> {
  inflight ??= Promise.resolve()
    .then(() => adminJson<InboxResponse>(`${apiUrl("/admin/inbox")}?limit=1`))
    .then((data) => {
      counts = Object.fromEntries((data?.needs_you ?? []).map((n) => [n.key, n.count])) as NeedsYouCounts;
      listeners.forEach((l) => l());
    })
    .catch(() => undefined)
    .finally(() => { inflight = null; });
  return inflight;
}

const onChanged = () => void refresh();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNeedsYouCounts(): NeedsYouCounts {
  useEffect(() => {
    users += 1;
    if (users === 1) {
      void refresh();
      window.addEventListener("admin-inbox-changed", onChanged);
    }
    return () => {
      users -= 1;
      if (users === 0) window.removeEventListener("admin-inbox-changed", onChanged);
    };
  }, []);
  const all = useSyncExternalStore(subscribe, () => counts);
  const { isOwner, permissions } = useAdminRole();
  return useMemo(() => {
    const can = (p: Permission) => permissions.includes(p);
    return Object.fromEntries(Object.entries(all).filter(([key]) => seesNeedsYou(key, can, isOwner))) as NeedsYouCounts;
  }, [all, isOwner, permissions]);
}
