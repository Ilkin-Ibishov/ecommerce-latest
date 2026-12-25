import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Notice } from "@/components/ui/notice";
import { Spinner } from "@/components/ui/spinner";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { cashErrorKey, cashGet, type CashBoxState, type CashPerson } from "@/components/admin/cash/cash-api";
import { CashStart } from "@/components/admin/cash/CashStart";
import { CashCountSection } from "@/components/admin/cash/CashCountSection";
import { CashCloseSection } from "@/components/admin/cash/CashCloseSection";
import { CashMovementForm } from "@/components/admin/cash/CashMovementForm";
import { CashPeriodSummary } from "@/components/admin/cash/CashPeriodSummary";
import { RecentCloses } from "@/components/admin/cash/RecentCloses";
import { ExpenseForm } from "@/components/admin/money/ExpenseForm";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import type { CashMessage } from "@/components/admin/cash/use-cash-action";

import { dButtonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
// "Kassa" (S7, docs/archive/design-notes/s7-till-close.md §5): start the box, count it blind, close it, and record
// cash put in or taken out. The owner also sees where expected cash comes from and what waits for them.
export default function CashBoxPage() {
  const { t } = useI18n();
  const { can, allows } = useAdminRole();
  // #541: same keys as the cash routes (history money.view, start money.manage, counts and moves counter.manage).
  const works = can("counter.manage");
  const [state, setState] = useState<CashBoxState | null>(null);
  const [people, setPeople] = useState<CashPerson[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState<CashMessage | null>(null);
  // Pul v2: the two forms wait behind buttons, so the page opens on the count and the close.
  const [sheet, setSheet] = useState<"move" | "expense" | null>(null);
  const [tick, setTick] = useState(0);

  const load = useCallback(() => {
    setError(null);
    cashGet<CashBoxState>("/admin/cash/box").then(setState).catch((e: unknown) => setError(t(cashErrorKey(e))));
    setTick((n) => n + 1);
  }, [t]);
  useEffect(load, [load]);
  useEffect(() => {
    cashGet<{ items: CashPerson[] }>("/admin/cash/people").then((r) => setPeople(r.items)).catch(() => setPeople([]));
  }, []);

  const counts = state?.my_counts ?? [];
  // Pul audit 2026-12-24: a period left open for days hides a gap until it is too old to explain.
  const openDays = state?.since ? Math.floor((Date.now() - Date.parse(state.since)) / 86_400_000) : 0;
  const last = counts.at(-1);
  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        title={t("Admin.Cash.title")}
        subtitle={t("Admin.Cash.subtitle")}
        actions={
          <>
            {can("money.view") && <Link href="/admin/cash/history" className={dButtonVariants({ variant: "outline" })}>{t("Admin.Cash.historyLink")}</Link>}
          </>
        }
      />
      {error && <Notice tone="danger">{error}</Notice>}
      {closed && <Notice tone={closed.tone}>{closed.text}</Notice>}
      {!state && !error && <Spinner />}
      {state && !state.started && <CashStart canStart={can("money.manage")} onStarted={load} />}
      {state?.started && state.period_close_id && (
        <>
          {state.since && <p className="inline-flex items-center gap-2 text-sm text-text-2"><span aria-hidden="true" className="size-2 rounded-full bg-success" />{t("Admin.Cash.since").replace("{date}", formatDateTime(state.since))}</p>}
          {openDays >= 1 && <Notice tone="warning">{t("Admin.Cash.openLong").replace("{n}", String(openDays))}</Notice>}
          {(state.closes_waiting ?? 0) > 0 && (
            <Notice tone="warning">{t("Admin.Cash.closesWaiting").replace("{n}", String(state.closes_waiting))}</Notice>
          )}
          {(state.handovers_waiting ?? 0) > 0 && (
            <Notice tone="warning">{t("Admin.Cash.handoversWaiting").replace("{n}", String(state.handovers_waiting))}</Notice>
          )}
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] lg:items-start">
            <div className="min-w-0 space-y-5">
              {works && <CashCountSection counts={counts} onCounted={load} />}
              {works && last && (
                <CashCloseSection key={last.id} periodId={state.period_close_id} last={last}
                  countsInPeriod={counts.length} people={people} onClosed={(m) => { setClosed(m); load(); }} />
              )}
            </div>
            {/* Phones: the owner's expected cash comes first, then the count; the column's children join the grid. */}
            <div className="min-w-0 space-y-5 max-lg:contents lg:sticky lg:top-4">
              <div className="min-w-0 max-lg:order-first empty:hidden"><CashPeriodSummary state={state} /></div>
              {(works || allows("counter.manage|money.out")) && (
                <div className="flex gap-2">
                  {works && <button type="button" onClick={() => setSheet("move")}
                    className={cn(dButtonVariants({ variant: "outline" }), "min-h-11 flex-1 md:min-h-10")}>{t("Admin.MoneyV2.cashMoveButton")}</button>}
                  {allows("counter.manage|money.out") && <button type="button" onClick={() => setSheet("expense")}
                    className={cn(dButtonVariants({ variant: "outline" }), "min-h-11 flex-1 md:min-h-10")}>{t("Admin.MoneyV2.cashExpenseButton")}</button>}
                </div>
              )}
              {can("money.view") && <RecentCloses refresh={tick} />}
              <BottomSheet open={sheet === "move"} onOpenChange={(o) => setSheet(o ? "move" : null)} title={t("Admin.Cash.movementTitle")}>
                <CashMovementForm variant="dialog" people={people} onSaved={load} />
              </BottomSheet>
              <BottomSheet open={sheet === "expense"} onOpenChange={(o) => setSheet(o ? "expense" : null)} title={t("Admin.MoneyV2.cashExpenseButton")}>
                <ExpenseForm variant="dialog" people={people} owner={false} onSaved={load} />
              </BottomSheet>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
