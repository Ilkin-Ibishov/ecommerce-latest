import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { DenominationCount } from "./DenominationCount";
import { cashPost, countIsValid, countsOf, type CountDraft } from "./cash-api";
import { useCashAction } from "./use-cash-action";

// The first count of the box (S7 AC 1): a holder of money.manage starts it, once (#541); until then nothing is expected.
export function CashStart({ canStart, onStarted }: { canStart: boolean; onStarted: () => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<CountDraft>({});
  const { busy, message, run } = useCashAction();
  if (!canStart) return <Notice tone="warning">{t("Admin.Cash.notStartedStaff")}</Notice>;
  const start = () => run(() => cashPost("/admin/cash/start", { counts: countsOf(draft) }), () => {
    onStarted();
    return { tone: "success", text: t("Admin.Cash.started") };
  });
  return (
    <section className="d-rise space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6">
      <p className="text-sm text-text-2">{t("Admin.Cash.notStartedOwner")}</p>
      <DenominationCount value={draft} onChange={setDraft} disabled={busy} />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="button" variant="accent" size="md" className="w-full rounded-[10px] sm:w-auto" onClick={start} disabled={busy || !countIsValid(draft)}>{t("Admin.Cash.startButton")}</Button>
    </section>
  );
}
