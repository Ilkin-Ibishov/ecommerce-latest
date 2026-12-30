import type { QueryClient } from "@tanstack/react-query";
import type { AdminTodayResponse } from "@workspace/api-client-react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { DEFAULT_QUERY_GC_MS } from "@/lib/query-defaults";

/** An answer this young is not read again when Today mounts: it is the one started with the session check. */
export const TODAY_FRESH_MS = 2_000;

/** The Today screen's one request (GET /admin/today), shared by useTodayData and the early start in useAdminSession. */
export function todayQuery(storeId: string | null, userId: string | null, reloadNonce: number) {
  return {
    queryKey: ["admin", "today", storeId, userId, reloadNonce] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => adminJson<AdminTodayResponse>(apiUrl("/admin/today"), { signal }),
    gcTime: DEFAULT_QUERY_GC_MS,
    retry: false,
  };
}

/**
 * Starts Today's request with the session check instead of after GET /admin/me and the shell (#890: ~0.7 s sooner).
 * Only when Today is the page being opened; the server still checks the caller's keys.
 */
export function startTodayEarly(client: QueryClient | undefined, pathname: string, storeId: string | null, userId: string): void {
  if (!client || pathname.replace(/(.)\/+$/, "$1") !== "/admin") return;
  void client.prefetchQuery(todayQuery(storeId, userId, 0));
}
