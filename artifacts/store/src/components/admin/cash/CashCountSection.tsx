import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { DenominationCount } from "./DenominationCount";
import { cashPost, countIsValid, countsOf, countTotal, type CashCount, type CountDraft } from "./cash-api";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useCashAction } from "./use-cash-action";

// A blind count (S7 AC 2-4, rules §6): the person counts before they see what was expected. After the count
// they see the difference; a difference asks for a second count before the box can be closed.
export function CashCountSection({ counts, onCounted }: { counts: CashCount[]; onCounted: () => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<CountDraft>({});
  const { busy, message, run } = useCashAction();
  const { confirm, dialogProps } = useConfirm();
  const last = counts.at(-1);
  const save = () => run(() => cashPost("/admin/cash/counts", { counts: countsOf(draft) }), () => {
    setDraft({});
    onCounted();
    return { tone: "success", text: t("Admin.Cash.countSaved") };
  });
  // Pul audit B5: an empty count reads as "the box is empty" and shows the whole expected cash as a shortfall, so ask.
  const submit = () => countTotal(draft) > 0 ? save() : confirm({
    title: t("Admin.Cash.emptyCountTitle"), message: t("Admin.Cash.emptyCountMessage"), onConfirm: () => void save(),
  });
  let advice: string | null = null;
  if (last) {
    advice = last.difference === 0
      ? t("Admin.Cash.countMatches")
      : counts.length < 2 ? t("Admin.Cash.countDiffersFirst") : t("Admin.Cash.countDiffersAgain");
  }
  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6">
      <DenominationCount value={draft} onChange={setDraft} disabled={busy} />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="button" variant="accent" size="md" className="w-full rounded-[10px] sm:w-auto" onClick={submit} disabled={busy || !countIsValid(draft)}>{t("Admin.Cash.countButton")}</Button>
      <ConfirmDialog {...dialogProps} confirmLabel={t("Admin.Cash.emptyCountConfirm")} cancelLabel={t("Admin.Common.cancel")} />
      {last && (
        <div className="space-y-2 border-t border-border pt-3 text-sm" aria-live="polite">
          <dl className="grid grid-cols-3 gap-2">
            <div className="rounded-[10px] bg-muted p-3"><dt className="text-xs text-muted-foreground">{t("Admin.Cash.lastCount")}</dt><dd><Money value={last.counted_amount} className="font-semibold text-ink" /></dd></div>
            <div className="rounded-[10px] bg-muted p-3"><dt className="text-xs text-muted-foreground">{t("Admin.Cash.expected")}</dt><dd><Money value={last.expected_amount} className="text-ink" /></dd></div>
            <div className="rounded-[10px] bg-muted p-3"><dt className="text-xs text-muted-foreground">{t("Admin.Cash.countDifference")}</dt><dd><Money value={last.difference} signed tone="auto" className="font-semibold" /></dd></div>
          </dl>
          {advice && <Notice tone={last.difference === 0 ? "success" : "warning"}>{advice}</Notice>}
        </div>
      )}
    </section>
  );
}
