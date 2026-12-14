import { useCallback, useEffect, useRef, useState } from "react";
import { ShieldAlert, TrendingDown } from "lucide-react";
import type { LossReportResponse } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { COURIER_GROUP, UNKNOWN_GROUP, bakuWeek, groupLossRows, totalsByKind } from "./loss-report/group";
import { LossLinesTable } from "./loss-report/LossLinesTable";

/** Stock control (loss) report, owner only (rules §3, AC 21): per staff member and kind, default this Baku week. */
export default function LossReportPage() {
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const { isAdmin, loading: roleLoading } = useAdminRole();
  const [week] = useState(() => bakuWeek(Date.now()));
  const [from, setFrom] = useState(week.from);
  const [to, setTo] = useState(week.to);
  const [report, setReport] = useState<LossReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(async (f: string, tt: string) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ from: f, to: tt });
      const data = await adminJson<LossReportResponse>(apiUrl(`/admin/reports/losses?${params.toString()}`));
      if (seq === seqRef.current) setReport(data);
    } catch (err: unknown) {
      if (seq !== seqRef.current) return;
      setReport(null);
      setError(err instanceof Error && err.message ? err.message : tRef.current("Admin.StockLoss.loadFailed"));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void load(week.from, week.to);
  }, [isAdmin, load, week]);

  if (roleLoading) {
    return <div className="text-center py-12 text-sm text-muted-foreground">{t("Admin.Common.loading")}</div>;
  }
  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto my-12 p-6 rounded-2xl border border-border bg-card text-center space-y-3">
        <ShieldAlert size={36} className="text-destructive mx-auto" aria-hidden="true" />
        <h2 className="text-lg font-bold text-foreground">{t("Admin.Layout.adminAccessRequired")}</h2>
        <p className="text-xs text-muted-foreground">{t("Admin.StockLoss.ownerOnlyNotice")}</p>
      </div>
    );
  }

  const rows = report?.rows ?? [];
  const groups = groupLossRows(rows);
  const groupName = (key: string, name: string | null) =>
    key === COURIER_GROUP
      ? t("Admin.StockLoss.courierRow")
      : key === UNKNOWN_GROUP
        ? t("Admin.StockLoss.unknownStaff")
        : name || t("Admin.StockLoss.unknownStaff");

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[32px] flex items-center gap-2">
          <TrendingDown size={24} className="text-brand" aria-hidden="true" />
          {t("Admin.StockLoss.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("Admin.StockLoss.subtitle")}</p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load(from, to);
        }}
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-4"
      >
        <Field label={t("Admin.StockLoss.from")}>
          <Input type="date" required value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={t("Admin.StockLoss.to")}>
          <Input type="date" required value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Button type="submit" disabled={loading}>{t("Admin.StockLoss.apply")}</Button>
        <Button
          type="button"
          variant="outline"
          disabled={loading}
          onClick={() => {
            const w = bakuWeek(Date.now());
            setFrom(w.from);
            setTo(w.to);
            void load(w.from, w.to);
          }}
        >
          {t("Admin.StockLoss.thisWeek")}
        </Button>
      </form>

      {error && <Notice tone="danger">{error}</Notice>}
      {loading && <p className="text-sm text-muted-foreground">{t("Admin.StockLoss.loading")}</p>}
      {!loading && !error && report && rows.length === 0 && <Notice>{t("Admin.StockLoss.empty")}</Notice>}

      {!loading && rows.length > 0 && (
        <>
          {groups.map((g) => (
            <LossLinesTable key={g.key} caption={groupName(g.key, g.name)} lines={g.lines} />
          ))}
          <LossLinesTable caption={t("Admin.StockLoss.grandTotal")} lines={totalsByKind(rows)} />
          <p className="text-xs text-muted-foreground">{t("Admin.StockLoss.valueNote")} {t("Admin.StockLoss.voidNote")}</p>
        </>
      )}
    </div>
  );
}
