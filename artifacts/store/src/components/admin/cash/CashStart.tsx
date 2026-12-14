import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { DenominationCount } from "./DenominationCount";
import { cashPost, countIsValid, countsOf, type CountDraft } from "./cash-api";
import { useCashAction } from "./use-cash-action";

// The first count of the box (S7 AC 1): only the owner starts it, once; until then nothing is expected.
export function CashStart({ isOwner, onStarted }: { isOwner: boolean; onStarted: () => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<CountDraft>({});
  const { busy, message, run } = useCashAction();
  if (!isOwner) return <Notice tone="warning">{t("Admin.Cash.notStartedStaff")}</Notice>;
  const start = () => run(() => cashPost("/admin/cash/start", { counts: countsOf(draft) }), () => {
    onStarted();
    return { tone: "success", text: t("Admin.Cash.started") };
  });
  return (
    <section className="space-y-4 rounded-lg border border-border p-4">
      <p className="text-sm">{t("Admin.Cash.notStartedOwner")}</p>
      <DenominationCount value={draft} onChange={setDraft} disabled={busy} />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="button" onClick={start} disabled={busy || !countIsValid(draft)}>{t("Admin.Cash.startButton")}</Button>
    </section>
  );
}
