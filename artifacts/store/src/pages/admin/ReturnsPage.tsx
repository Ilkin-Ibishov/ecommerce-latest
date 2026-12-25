import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { Plus } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { Badge } from "@/components/ui/badge";
import type { Tone } from "@/lib/design/tones";
import { STATUS_LABEL, type ReturnRow, type ReturnStatus } from "@/lib/returns";

import { dButtonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { orderNo } from "@workspace/common";
type Filter = "all" | ReturnStatus;
const RETURN_TONE: Record<ReturnStatus, Tone> = { needs_owner: "warning", posted: "success", rejected: "neutral" };

// S11 returns list (AC 9, 13): the owner sees every return and the ones waiting for a decision first; a seller sees
// the returns they recorded. A return opens on its own page; a new one starts from a receipt or an order.
export default function ReturnsPage() {
  const { t } = useI18n();
  // #541: a new return (POST /admin/returns) needs orders.manage|counter.manage.
  const canCreate = useAdminRole().allows("orders.manage|counter.manage");
  const [filter, setFilter] = useState<Filter>("needs_owner");
  const [rows, setRows] = useState<ReturnRow[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async (f: Filter, signal?: AbortSignal) => {
    setError(false);
    try {
      const qs = f === "all" ? "" : `?status=${f}`;
      setRows(await adminJson<ReturnRow[]>(`${apiUrl("/admin/returns")}${qs}`, { signal }));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setError(true);
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    setRows(null);
    void load(filter, ctrl.signal);
    return () => ctrl.abort();
  }, [filter, load]);

  return (
    <div className="max-w-4xl space-y-5 md:space-y-6">
      <AdminPageHeader
        title={t("Admin.Returns.title")}
        subtitle={t("Admin.SellUi.returnsSubtitle")}
        actions={canCreate && (
          <Link href="/admin/returns/new" className={dButtonVariants()}>
            <Plus className="size-4" aria-hidden="true" />
            {t("Admin.Returns.new")}
          </Link>
        )}
      />
      <UnderlineTabs
        ariaLabel={t("Admin.Returns.filter")}
        active={filter}
        items={([
          ["needs_owner", "Admin.Returns.statusWaiting"],
          ["posted", "Admin.Returns.statusPosted"],
          ["rejected", "Admin.Returns.statusRejected"],
          ["all", "Admin.Returns.filterAll"],
        ] as const).map(([key, label]) => ({ key, label: t(label), onSelect: () => setFilter(key) }))}
      />
      {error && <Notice tone="danger">{t("Admin.Returns.loadFailed")}</Notice>}
      {rows === null && !error ? (
        <div role="status" aria-label={t("Admin.Common.loading")} className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
      ) : rows && rows.length === 0 ? (
        <EmptyState variant="muted" message={t("Admin.Returns.none")} />
      ) : (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {(rows ?? []).map((r) => (
            <li key={r.id} className="d-rise relative flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors duration-[120ms] hover:bg-muted/60 md:px-5">
              <div className="min-w-48 flex-1">
                <Link href={`/admin/returns/${r.id}`} className="tabular font-semibold text-ink after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
                  {t("Admin.Returns.number").replace("{n}", String(r.return_number))}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {r.source === "counter_sale"
                    ? t("Admin.Returns.fromSale").replace("{n}", String(r.sale_number ?? ""))
                    : t("Admin.Returns.fromOrder").replace("{id}", `#${orderNo({ id: r.order_id ?? "", order_number: r.order_number })}`)}
                  {" · "}{formatDateTime(r.created_at)}
                </p>
              </div>
              <Money value={r.refund_total} className="font-semibold text-ink" />
              <Badge variant={RETURN_TONE[r.status]}>{t(STATUS_LABEL[r.status])}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
