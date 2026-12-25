import { useState } from "react";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import type { BankState, MoneyActivity } from "./money-api";
import { BankActivity } from "./BankActivity";
import { BankCardDays } from "./BankCardDays";
import { BankCheckForm } from "./BankCheckForm";
import { BankMovementForm } from "./BankMovementForm";
import { BankStart } from "./BankStart";

// The bank block of the money page (S8 AC 4-10): what should be in the bank now, card money on its way, the card
// days to mark received, transfers, balance checks and the latest records.
export function BankPanel({ bank, activity, onChanged }: { bank: BankState; activity: MoneyActivity | null; onChanged: () => void }) {
  const { t } = useI18n();
  const { can } = useAdminRole(); // #541: bank start, payouts, movements and checks need money.manage
  const manages = can("money.manage");
  // Pul audit 2026-12-24: on a phone the transfer and balance-check forms open from two buttons in a sheet, so the
  // bank block reads as numbers, card days and records instead of two open forms.
  const phone = usePhoneLayout();
  const [sheet, setSheet] = useState<"move" | "check" | null>(null);
  if (!bank.started) return manages ? <BankStart onStarted={onChanged} /> : null;
  const expected = Number(bank.expected_in_bank ?? 0);
  return (
    <section aria-labelledby="bank-title" className="space-y-5 rounded-2xl border border-border bg-card p-4 md:p-6">
      <h2 id="bank-title" className="text-lg font-semibold tracking-[-0.02em] text-ink">{t("Admin.Money.bankTitle")}</h2>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 rounded-2xl bg-muted p-4 text-sm text-text-2 md:max-w-lg">
        <dt className="font-semibold text-ink">{t("Admin.Money.expectedInBank")}</dt>
        <dd className="text-right"><Money value={expected} className="text-xl font-semibold tracking-[-0.02em] text-ink" /></dd>
        <dt>{t("Admin.Money.inTransit")}</dt>
        <dd className="text-right"><Money value={bank.in_transit} /></dd>
        <dt>{t("Admin.Money.inTransitCommission")}</dt>
        <dd className="text-right"><Money value={-Number(bank.in_transit_commission ?? 0)} /></dd>
        <dt>{t("Admin.Money.expectedTotal")}</dt>
        <dd className="text-right"><Money value={bank.expected_total} /></dd>
      </dl>
      {bank.last_check_at && (
        <p className="text-xs text-muted-foreground">
          {t("Admin.Money.lastCheck").replace("{date}", formatDateTime(bank.last_check_at))} · {t("Admin.Money.commissionRate").replace("{pct}", String(bank.commission_pct))}
        </p>
      )}
      {manages && <BankCardDays days={bank.card_days ?? []} onSaved={onChanged} />}
      {manages && !phone && <BankMovementForm onSaved={onChanged} />}
      {manages && !phone && <BankCheckForm expected={expected} onSaved={onChanged} />}
      {manages && phone && (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="min-h-11 rounded-[10px]" onClick={() => setSheet("move")}>{t("Admin.Money.bankMoveTitle")}</Button>
          <Button type="button" variant="outline" className="min-h-11 rounded-[10px]" onClick={() => setSheet("check")}>{t("Admin.Money.bankCheckTitle")}</Button>
          <BottomSheet open={sheet !== null} onOpenChange={(open) => { if (!open) setSheet(null); }}
            title={t(sheet === "check" ? "Admin.Money.bankCheckTitle" : "Admin.Money.bankMoveTitle")}>
            {sheet === "move" && <BankMovementForm onSaved={onChanged} />}
            {sheet === "check" && <BankCheckForm expected={expected} onSaved={onChanged} />}
          </BottomSheet>
        </div>
      )}
      {activity && <BankActivity activity={activity} onChanged={onChanged} />}
    </section>
  );
}
