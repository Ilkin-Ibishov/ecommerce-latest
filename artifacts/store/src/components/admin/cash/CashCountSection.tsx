import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { DenominationCount } from "./DenominationCount";
import { cashPost, countIsValid, countsOf, type CashCount, type CountDraft } from "./cash-api";
import { useCashAction } from "./use-cash-action";

// A blind count (S7 AC 2-4, rules §6): the person counts before they see what was expected. After the count
// they see the difference; a difference asks for a second count before the box can be closed.
export function CashCountSection({ counts, onCounted }: { counts: CashCount[]; onCounted: () => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<CountDraft>({});
  const { busy, message, run } = useCashAction();
  const last = counts.at(-1);
  const save = () => run(() => cashPost("/admin/cash/counts", { counts: countsOf(draft) }), () => {
    setDraft({});
    onCounted();
    return { tone: "success", text: t("Admin.Cash.countSaved") };
  });
  let advice: string | null = null;
  if (last) {
    advice = last.difference === 0
      ? t("Admin.Cash.countMatches")
      : counts.length < 2 ? t("Admin.Cash.countDiffersFirst") : t("Admin.Cash.countDiffersAgain");
  }
  return (
    <section className="space-y-4 rounded-lg border border-border p-4">
      <DenominationCount value={draft} onChange={setDraft} disabled={busy} />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="button" onClick={save} disabled={busy || !countIsValid(draft)}>{t("Admin.Cash.countButton")}</Button>
      {last && (
        <div className="space-y-2 border-t border-border pt-3 text-sm" aria-live="polite">
          <p>
            {t("Admin.Cash.lastCount")}: <Money value={last.counted_amount} className="font-semibold" />
            {" · "}{t("Admin.Cash.expected")}: <Money value={last.expected_amount} />
            {" · "}{t("Admin.Cash.countDifference")}: <Money value={last.difference} signed tone="auto" />
          </p>
          {advice && <Notice tone={last.difference === 0 ? "success" : "warning"}>{advice}</Notice>}
        </div>
      )}
    </section>
  );
}
