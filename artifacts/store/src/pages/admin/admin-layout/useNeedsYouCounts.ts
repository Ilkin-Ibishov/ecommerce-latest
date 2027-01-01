import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Permission } from "@workspace/common";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import type { InboxResponse } from "@/components/admin/notifications/types";
import type { NeedsYouKey } from "./modules";

/**
 * NAV-1: the bell count and the red pills on modules and tabs, both from GET /admin/inbox/count. Every consumer shares
 * one copy and one request; it refreshes on "admin-inbox-changed". A failed load keeps the last counts (pills are a
 * hint, never a blocker).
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

interface Inbox {
  count: number;
  needsYou: NeedsYouCounts;
}
interface CountResponse {
  count?: unknown;
  needs_you?: InboxResponse["needs_you"];
}

const EMPTY: Inbox = { count: 0, needsYou: {} };
let inbox: Inbox = EMPTY;
let inflight: Promise<void> | null = null;
let generation = 0;
let again = false;
let users = 0;
const listeners = new Set<() => void>();

function publish(next: Inbox): void {
  inbox = next;
  listeners.forEach((l) => l());
}

async function load(): Promise<void> {
  const started = generation;
  const res = await adminFetch(apiUrl("/admin/inbox/count"));
  if (!res.ok) return;
  const json = (await res.json()) as CountResponse;
  // An API from before needs_you was part of the count (it is deployed by hand): ask the inbox for the pills.
  // If that fails, the count is still good and the previous pills stay.
  const needs = json.needs_you
    ?? (await adminJson<InboxResponse>(`${apiUrl("/admin/inbox")}?limit=1`).catch(() => undefined))?.needs_you;
  if (started !== generation) return;
  publish({
    count: typeof json.count === "number" ? json.count : inbox.count,
    needsYou: needs ? (Object.fromEntries(needs.map((n) => [n.key, n.count])) as NeedsYouCounts) : inbox.needsYou,
  });
}

export function refreshInbox(): Promise<void> {
  inflight ??= load()
    .catch(() => undefined)
    .finally(() => {
      inflight = null;
      // A change announced while that request was out may not be in its answer.
      if (again) {
        again = false;
        void refreshInbox();
      }
    });
  return inflight;
}

/** Sign-out: the next person must not see these numbers. */
export function clearInbox(): void {
  generation += 1;
  again = false;
  publish(EMPTY);
}

const onChanged = () => {
  if (inflight) again = true;
  else void refreshInbox();
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The shared copy. `enabled`: false until the caller knows someone of the team is signed in. */
export function useInbox(enabled = true): Inbox {
  useEffect(() => {
    if (!enabled) return;
    users += 1;
    if (users === 1) {
      void refreshInbox();
      window.addEventListener("admin-inbox-changed", onChanged);
    }
    return () => {
      users -= 1;
      if (users === 0) window.removeEventListener("admin-inbox-changed", onChanged);
    };
  }, [enabled]);
  return useSyncExternalStore(subscribe, () => inbox);
}

export function useNeedsYouCounts(): NeedsYouCounts {
  const all = useInbox().needsYou;
  const { isOwner, permissions } = useAdminRole();
  return useMemo(() => {
    const can = (p: Permission) => permissions.includes(p);
    return Object.fromEntries(Object.entries(all).filter(([key]) => seesNeedsYou(key, can, isOwner))) as NeedsYouCounts;
  }, [all, isOwner, permissions]);
}
