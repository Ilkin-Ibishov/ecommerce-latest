import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AdminTodayResponse } from "@workspace/api-client-react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { toastAdminError } from "@/hooks/use-toast";
import { DEFAULT_QUERY_GC_MS } from "@/lib/query-defaults";
import { getStoreId } from "@/lib/store-context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { mapToday } from "./today-response";

/** Everything the Today screen shows, in one request (docs/archive/design-notes/admin-today-one-request.md). */
export function useTodayData(t: (key: string) => string, reloadNonce: number) {
  const tRef = useRef(t);
  tRef.current = t;
  const storeId = getStoreId();
  const { userId } = useAdminRole();

  const query = useQuery({
    queryKey: ["admin", "today", storeId, userId, reloadNonce],
    queryFn: ({ signal }) => adminJson<AdminTodayResponse>(apiUrl("/admin/today"), { signal }),
    staleTime: 0, // money and counts: read again on every visit, the cached value shows meanwhile
    gcTime: DEFAULT_QUERY_GC_MS,
    retry: false,
  });

  const { data, error, isPending, isError } = query;
  const mapped = useMemo(() => mapToday(data, isPending, isError), [data, isPending, isError]);

  useEffect(() => {
    if (error) toastAdminError(tRef.current, error);
  }, [error]);
  useEffect(() => {
    if (mapped.summaryFailed) toastAdminError(tRef.current);
  }, [mapped.summaryFailed]);

  const loadError = error
    ? error instanceof Error && !(error instanceof SyntaxError) && error.message
      ? error.message
      : t("Admin.Common.error")
    : mapped.summaryFailed ? t("Admin.Common.error") : null;

  return { ...mapped, loading: isPending, loadError };
}
