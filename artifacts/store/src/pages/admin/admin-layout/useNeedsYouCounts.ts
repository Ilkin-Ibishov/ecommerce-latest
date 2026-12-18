import { useEffect, useSyncExternalStore } from "react";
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
  return useSyncExternalStore(subscribe, () => counts);
}
