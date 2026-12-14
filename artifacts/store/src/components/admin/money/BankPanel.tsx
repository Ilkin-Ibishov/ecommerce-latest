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
  if (!bank.started) return <BankStart onStarted={onChanged} />;
  const expected = Number(bank.expected_in_bank ?? 0);
  return (
    <section aria-labelledby="bank-title" className="space-y-4 rounded-lg border border-border p-4">
      <h2 id="bank-title" className="text-base font-semibold">{t("Admin.Money.bankTitle")}</h2>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        <dt className="font-semibold">{t("Admin.Money.expectedInBank")}</dt>
        <dd className="text-right font-semibold"><Money value={expected} /></dd>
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
      <BankCardDays days={bank.card_days ?? []} onSaved={onChanged} />
      <BankMovementForm onSaved={onChanged} />
      <BankCheckForm expected={expected} onSaved={onChanged} />
      {activity && <BankActivity activity={activity} onChanged={onChanged} />}
    </section>
  );
}
