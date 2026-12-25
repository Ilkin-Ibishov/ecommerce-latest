import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { AlertCircle, History, LifeBuoy, SearchX, WifiOff } from "lucide-react";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/format-date";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { KNOWN_AUDIT_ACTIONS, ACTION_LABEL_KEYS } from "@/components/admin/audit-action-labels";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { dButtonVariants } from "@/components/ui/button";
import { AuditEntry } from "@/pages/admin/audit/AuditEntry";
import { AuditDetail } from "@/pages/admin/audit/AuditDetail";
import { AuditFilterBar } from "@/pages/admin/audit/AuditFilterBar";
import { groupAuditLines, relativeDay, splitByDay } from "@/pages/admin/audit/audit-feed";
import { useAuditFeed, useAuditPeople, useSupportUntil } from "@/pages/admin/audit/useAuditFeed";
import {
  EMPTY_FILTERS, buildAuditHref, parseAuditFilters, toLocalEndOfDayIso, toLocalStartOfDayIso, type AuditFilters,
} from "@/pages/admin/audit/audit-filters";

export { KNOWN_AUDIT_ACTIONS, buildAuditHref, parseAuditFilters, toLocalEndOfDayIso, toLocalStartOfDayIso };

function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Wide screens show the detail beside the feed; phones open it as a bottom sheet. */
function useWide(): boolean {
  const query = "(min-width: 1024px)";
  const [wide, setWide] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = typeof window !== "undefined" ? window.matchMedia?.(query) : undefined;
    if (!mq) return;
    const on = () => setWide(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return wide;
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return online;
}

/**
 * "Kim nə etdi" (redesign, owner decision 2026-12-24): a feed grouped by day, one plain sentence per entry,
 * repeats folded, Satio support's open visit on top, and the detail beside the feed or in a bottom sheet.
 */
export default function AdminAuditPage() {
  const { t } = useI18n();
  const rawSearch = useSearch();
  const [, setLocation] = useLocation();
  const { userId } = useAdminRole();
  const filters = useMemo(() => parseAuditFilters(rawSearch), [rawSearch]);
  const people = useAuditPeople();
  const supportUntil = useSupportUntil();
  const online = useOnline();
  const wide = useWide();
  const { lines, count, loading, error, loadedAt, loadMore, retry, hasMore } = useAuditFeed(filters);
  const days = useMemo(() => splitByDay(groupAuditLines(lines)), [lines]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = days.flatMap((d) => d.groups).find((g) => g.key === selectedKey) ?? null;
  const filtered = Object.values(filters).some((v) => v !== "");

  const onChange = (next: AuditFilters) => { setSelectedKey(null); setLocation(buildAuditHref(next)); };
  const dayTitle = (date: Date) => {
    const rel = relativeDay(date);
    return rel === "today" ? t("Admin.AuditFeed.today") : rel === "yesterday" ? t("Admin.AuditFeed.yesterday") : formatDate(date);
  };
  const selectedAction = selected?.lines[0]?.action;
  const sheetTitle = selectedAction && ACTION_LABEL_KEYS[selectedAction] ? t(ACTION_LABEL_KEYS[selectedAction]!) : t("Admin.Audit.title");

  return (
    <div className="space-y-4 md:space-y-5">
      <AdminPageHeader
        title={t("Admin.Audit.title")}
        subtitle={<><span>{t("Admin.AuditFeed.subtitle")}</span>{" · "}<span className="tabular">{t("Admin.Audit.entries").replace("{count}", String(count))}</span></>}
      />

      {supportUntil && (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-warning-text">
          <LifeBuoy size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">{t("Admin.AuditFeed.supportTitle")}</p>
            <p className="mt-0.5 text-[13px] leading-snug">{t("Admin.AuditFeed.supportBody").replace("{time}", hhmm(supportUntil))}</p>
          </div>
        </div>
      )}

      <AuditFilterBar filters={filters} people={people} onChange={onChange} />

      {!online && loadedAt && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-[13px] text-ink">
          <WifiOff size={16} aria-hidden="true" />
          {t("Admin.AuditFeed.offline").replace("{time}", hhmm(loadedAt))}
        </p>
      )}

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <section className="min-w-0 flex-1 overflow-hidden rounded-[14px] border border-border bg-card" aria-busy={loading}>
          {error && lines.length === 0 ? (
            <EmptyState variant="panel" role="alert" icon={AlertCircle} title={t("Admin.AuditFeed.errorTitle")} message={t("Admin.AuditFeed.errorBody")}>
              <button type="button" onClick={retry} className={dButtonVariants({ variant: "outline" })}>{t("Admin.AuditFeed.retry")}</button>
            </EmptyState>
          ) : loading && lines.length === 0 ? (
            <ul aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <li key={i} className="flex gap-3 border-t border-border px-4 py-3.5 first:border-t-0">
                  <Skeleton className="size-9 rounded-full" />
                  <div className="flex-1 space-y-2 pt-1"><Skeleton className="h-2.5 w-4/5" /><Skeleton className="h-2.5 w-2/5" /></div>
                </li>
              ))}
            </ul>
          ) : lines.length === 0 ? (
            filtered ? (
              <EmptyState variant="panel" icon={SearchX} title={t("Admin.AuditFeed.filteredTitle")} message={t("Admin.AuditFeed.filteredBody")}>
                <button type="button" onClick={() => onChange(EMPTY_FILTERS)} className={dButtonVariants({ variant: "outline" })}>
                  {t("Admin.AuditFeed.clearFilters")}
                </button>
              </EmptyState>
            ) : (
              <EmptyState variant="panel" icon={History} title={t("Admin.AuditFeed.emptyTitle")} message={t("Admin.AuditFeed.emptyBody")} />
            )
          ) : (
            <>
              {days.map((day) => (
                <div key={day.key}>
                  <h2 className="px-4 pb-2 pt-4 text-[15px] font-semibold text-ink md:px-5">{dayTitle(day.date)}</h2>
                  {day.groups.map((g) => (
                    <AuditEntry key={g.key} group={g} myId={userId} selected={g.key === selectedKey} onOpen={() => setSelectedKey(g.key)} />
                  ))}
                </div>
              ))}
              {hasMore && (
                <div className="border-t border-border p-4 text-center">
                  <button type="button" onClick={loadMore} disabled={loading} className={dButtonVariants({ variant: "outline" })}>
                    {t("Admin.AuditFeed.loadMore")}
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {wide && selected && (
          <aside className="w-[380px] shrink-0 rounded-[14px] border border-border bg-card p-5 lg:sticky lg:top-4">
            <AuditDetail group={selected} myId={userId} />
          </aside>
        )}
      </div>

      {!wide && (
        <BottomSheet open={!!selected} onOpenChange={(o) => { if (!o) setSelectedKey(null); }} title={sheetTitle} bodyClassName="pb-6">
          {selected && <AuditDetail group={selected} myId={userId} />}
        </BottomSheet>
      )}
    </div>
  );
}
