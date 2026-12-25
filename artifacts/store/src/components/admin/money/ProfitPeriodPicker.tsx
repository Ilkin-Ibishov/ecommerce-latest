import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { formatDate } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import { comparePeriod, quickPeriod, type Period, type QuickPeriod } from "./profit-period";

const CHIPS: { kind: QuickPeriod; key: TranslationKey }[] = [
  { kind: "today", key: "Admin.MoneyV2.periodToday" },
  { kind: "days7", key: "Admin.MoneyV2.period7" },
  { kind: "month", key: "Admin.MoneyV2.periodMonth" },
];
const QUICK: { kind: QuickPeriod; key: TranslationKey }[] = [
  { kind: "yesterday", key: "Admin.MoneyV2.qYesterday" },
  { kind: "lastWeek", key: "Admin.MoneyV2.qLastWeek" },
  { kind: "lastMonth", key: "Admin.MoneyV2.qLastMonth" },
  { kind: "days30", key: "Admin.MoneyV2.q30" },
  { kind: "months3", key: "Admin.MoneyV2.q3m" },
  { kind: "year", key: "Admin.MoneyV2.qYear" },
];

export const rangeText = (p: Period) => p.from === p.to ? formatDate(p.from) : `${formatDate(p.from)} – ${formatDate(p.to)}`;
const same = (a: Period, b: Period) => a.from === b.from && a.to === b.to;

// Qazanc's period (canvas P4/P4a): three chips and "Dövr seç", which opens a sheet with more quick picks, two dates and
// the period the pick will be compared with, so the owner knows what the percentages mean before pressing "Göstər".
export function ProfitPeriodPicker({ period, onChange }: { period: Period; onChange: (p: Period) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(period);
  const bad = draft.from === "" || draft.to === "" || draft.from > draft.to;
  const chipOn = CHIPS.some((c) => same(quickPeriod(c.kind), period));
  const chip = (on: boolean) => cn(
    "d-press min-h-11 flex-1 rounded-[8px] px-3.5 text-sm transition-colors duration-[120ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none md:min-h-9",
    on ? "bg-background font-semibold text-ink shadow-sm" : "text-muted-foreground hover:text-ink",
  );
  const pick = (p: Period) => { onChange(p); setOpen(false); };
  const show = (e: FormEvent) => { e.preventDefault(); if (!bad) pick(draft); };
  return (
    <>
      <div role="group" aria-label={t("Admin.Money.presetsLabel")} className="flex w-full gap-1 rounded-[10px] bg-secondary p-1 sm:w-auto">
        {CHIPS.map((c) => {
          const range = quickPeriod(c.kind);
          return <button key={c.kind} type="button" aria-pressed={same(range, period)} className={chip(same(range, period))} onClick={() => onChange(range)}>{t(c.key)}</button>;
        })}
        <button type="button" aria-pressed={!chipOn} className={chip(!chipOn)} onClick={() => { setDraft(period); setOpen(true); }}>
          {t("Admin.MoneyV2.periodPick")}
        </button>
      </div>
      <BottomSheet open={open} onOpenChange={setOpen} title={t("Admin.MoneyV2.periodPick")}>
        <div className="space-y-5">
          <div>
            <p className="mb-2 text-[13px] font-semibold text-muted-foreground">{t("Admin.MoneyV2.pickQuick")}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {QUICK.map((q) => (
                <Button key={q.kind} type="button" variant="outline" className="min-h-11 md:min-h-10" onClick={() => pick(quickPeriod(q.kind))}>{t(q.key)}</Button>
              ))}
            </div>
          </div>
          <form onSubmit={show} className="space-y-3">
            <p className="text-[13px] font-semibold text-muted-foreground">{t("Admin.MoneyV2.pickOr")}</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("Admin.Money.fromLabel")}>
                <Input name="from" type="date" value={draft.from} max={draft.to} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
              </Field>
              <Field label={t("Admin.Money.toLabel")} error={bad ? t("Admin.Money.errPeriod") : undefined}>
                <Input name="to" type="date" value={draft.to} min={draft.from} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
              </Field>
            </div>
            {!bad && <p className="text-[13px] text-muted-foreground">{t("Admin.MoneyV2.pickCompare").replace("{range}", rangeText(comparePeriod(draft)))}</p>}
            <Button type="submit" className="min-h-11 w-full md:min-h-10" disabled={bad}>{t("Admin.Money.showPeriod")}</Button>
          </form>
        </div>
      </BottomSheet>
    </>
  );
}
