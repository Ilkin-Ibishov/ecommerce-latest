import type { ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import type { FilterGroup } from "./FilterBar";

const CHIP = "inline-flex min-h-11 items-center rounded-full border px-4 text-sm transition-colors duration-[120ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The "Filtr" sheet: each group's choices as wrapping chips; a tap applies the choice and closes the sheet. */
export default function FilterSheetBody({ open, onOpenChange, groups, extra, clearHref }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: FilterGroup[];
  extra?: ReactNode;
  clearHref?: string;
}) {
  const { t } = useI18n();
  const close = () => onOpenChange(false);
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("Admin.Common.filter")}
      footer={clearHref ? (
        <Link href={clearHref} onClick={close} className="inline-flex min-h-11 items-center text-sm font-medium text-ink underline-offset-2 hover:underline">
          {t("Admin.Common.filterClear")}
        </Link>
      ) : undefined}
    >
      <div className="space-y-5 pb-4">
        {groups.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h3 className="mb-2 text-[13px] font-medium text-muted-foreground">{g.label}</h3>
            <div className="flex flex-wrap gap-2">
              {g.items.map((item) => {
                const on = item.key === g.active;
                const cls = cn(CHIP, on ? "border-ink bg-ink font-semibold text-white" : "border-border bg-card text-ink");
                return item.href !== undefined ? (
                  <Link key={item.key} href={item.href} onClick={close} aria-current={on ? "true" : undefined} className={cls}>{item.label}</Link>
                ) : (
                  <button key={item.key} type="button" aria-pressed={on} onClick={() => { item.onSelect?.(); close(); }} className={cls}>{item.label}</button>
                );
              })}
            </div>
          </section>
        ))}
        {extra}
      </div>
    </BottomSheet>
  );
}
