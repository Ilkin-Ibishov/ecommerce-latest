import { useContext, useState } from "react";
import { QueryClient, QueryClientContext, useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { DEFAULT_QUERY_GC_MS, DEFAULT_QUERY_STALE_MS } from "@/lib/query-defaults";

/**
 * A cached admin read: 30 s fresh, shown at once on a revisit, thrown away after any write (admin-fetch.ts) and on
 * sign-out (keys start with "admin"). Without a QueryClientProvider (a component rendered alone) it keeps its own.
 */
export function useAdminQuery<T>(options: UseQueryOptions<T>) {
  const shared = useContext(QueryClientContext);
  const [own] = useState(() => (shared ? null : new QueryClient()));
  const client = shared ?? (own as QueryClient);
  const query = useQuery<T>(
    { staleTime: DEFAULT_QUERY_STALE_MS, gcTime: DEFAULT_QUERY_GC_MS, retry: false, ...options },
    client,
  );
  return { query, client };
}
