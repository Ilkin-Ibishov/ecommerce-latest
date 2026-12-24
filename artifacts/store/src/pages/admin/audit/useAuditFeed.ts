import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { selectAuditLog } from "@/lib/queries/admin-reads";
import { adminFetch } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import type { AuditLine } from "@/components/admin/audit-sentence";
import { openSupportUntil } from "@/pages/admin/audit/audit-feed";
import { actionsFilter, toLocalEndOfDayIso, toLocalStartOfDayIso, type AuditFilters } from "@/pages/admin/audit/audit-filters";
import type { AuditPerson } from "@/pages/admin/audit/AuditFilterBar";

export const PAGE_SIZE = 50;

/**
 * The feed's data: the newest lines for the filters, growing by 50 with "Daha əvvəlkiləri göstər". The query is
 * the same RLS-scoped read as before (owners only); a new filter starts again from the newest 50.
 */
export function useAuditFeed(filters: AuditFilters) {
  const [lines, setLines] = useState<AuditLine[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [nonce, setNonce] = useState(0);
  const key = JSON.stringify(filters);
  // Pages shown so far, for these filters only: new filters start again from the newest 50.
  const [pages, setPages] = useState({ key, n: 1 });
  const limit = (pages.key === key ? pages.n : 1) * PAGE_SIZE;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    const f = JSON.parse(key) as AuditFilters;
    const { actor, from, to, q } = f;
    selectAuditLog(createClient(), {
      actions: actionsFilter(f),
      actorId: actor || null,
      search: q,
      fromIso: from ? toLocalStartOfDayIso(from) : null,
      toIso: to ? toLocalEndOfDayIso(to) : null,
      offset: 0,
      limit,
    }).then(({ data, count: total, error: err }) => {
      if (cancelled) return;
      if (err) { setError(true); return; }
      setLines((data ?? []) as unknown as AuditLine[]);
      setCount(total ?? 0);
      setLoadedAt(new Date());
    }).catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [key, limit, nonce]);

  const loadMore = useCallback(() => setPages((p) => ({ key, n: (p.key === key ? p.n : 1) + 1 })), [key]);
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { lines, count, loading, error, loadedAt, loadMore, retry, hasMore: lines.length < count };
}

/** Satio support's open visit, read apart from the filters so the banner shows whatever the owner filters. */
export function useSupportUntil(): Date | null {
  const [until, setUntil] = useState<Date | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => selectAuditLog(createClient(), {
        actions: ["support_session_started", "support_session_ended"], fromIso: null, toIso: null, offset: 0, limit: 1,
      }))
      .then((res) => { if (!cancelled && res && !res.error) setUntil(openSupportUntil((res.data ?? []) as unknown as AuditLine[])); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return until;
}

/** The team (owner, sellers, couriers) for the Kim filter; a failed load leaves the filter with only "Hər kəs". */
export function useAuditPeople(): AuditPerson[] {
  const [people, setPeople] = useState<AuditPerson[]>([]);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => adminFetch(`${apiUrl("/admin/users")}?role=team&page=1`))
      .then((res) => (res?.ok ? res.json() : { users: [] }))
      .then((data: { users?: Array<{ id: string; full_name: string | null; phone: string | null }> }) => {
        if (cancelled) return;
        setPeople((data.users ?? []).map((u) => ({ id: u.id, name: u.full_name || u.phone || u.id.slice(0, 8) }))
          .sort((a, b) => a.name.localeCompare(b.name, "az")));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return people;
}
