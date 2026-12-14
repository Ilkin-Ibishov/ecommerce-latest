import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { STATUS_LABEL, type ReturnRow, type ReturnStatus } from "@/lib/returns";

type Filter = "all" | ReturnStatus;

// S11 returns list (AC 9, 13): the owner sees every return and the ones waiting for a decision first; a seller sees
// the returns they recorded. A return opens on its own page; a new one starts from a receipt or an order.
export default function ReturnsPage() {
  const { t } = useI18n();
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
    <div className="space-y-4 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("Admin.Returns.title")}</h1>
        <Link href="/admin/returns/new" className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground">
          {t("Admin.Returns.new")}
        </Link>
      </div>
      <SegmentedControl
        aria-label={t("Admin.Returns.filter")}
        value={filter}
        onValueChange={setFilter}
        className="max-w-md"
        options={[
          { value: "needs_owner", label: t("Admin.Returns.statusWaiting") },
          { value: "posted", label: t("Admin.Returns.statusPosted") },
          { value: "rejected", label: t("Admin.Returns.statusRejected") },
          { value: "all", label: t("Admin.Returns.filterAll") },
        ]}
      />
      {error && <Notice tone="danger">{t("Admin.Returns.loadFailed")}</Notice>}
      {rows === null && !error ? (
        <p className="py-6 text-sm text-muted-foreground">{t("Admin.Common.loading")}</p>
      ) : rows && rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">{t("Admin.Returns.none")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {(rows ?? []).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-48 flex-1">
                <Link href={`/admin/returns/${r.id}`} className="font-medium text-brand underline">
                  {t("Admin.Returns.number").replace("{n}", String(r.return_number))}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {r.source === "counter_sale"
                    ? t("Admin.Returns.fromSale").replace("{n}", String(r.sale_number ?? ""))
                    : t("Admin.Returns.fromOrder").replace("{id}", (r.order_id ?? "").slice(0, 8).toUpperCase())}
                  {" · "}{formatDateTime(r.created_at)}
                </p>
              </div>
              <Money value={r.refund_total} className="tabular-nums" />
              <Badge variant={r.status === "posted" ? "success" : r.status === "needs_owner" ? "warning" : "secondary"}>
                {t(STATUS_LABEL[r.status])}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
