import { useI18n } from "@/lib/i18n/context";
import { Money } from "@/components/ui/money";
import { REFUND_LABEL, type ReturnRefund } from "@/lib/returns";

// How the money goes back: one line per way (cash, card, card to card, lower debt), and the delivery fee when the
// whole order came back.
export function ReturnRefunds({ refunds, feeRefund }: { refunds: ReturnRefund[]; feeRefund: number }) {
  const { t } = useI18n();
  return (
    <ul className="space-y-1.5 text-sm text-text-2">
      {refunds.map((r) => (
        <li key={r.method} className="flex justify-between gap-4">
          <span>{t(REFUND_LABEL[r.method])}</span>
          <Money value={r.amount} className="font-semibold text-ink" />
        </li>
      ))}
      {feeRefund > 0 && <li className="text-muted-foreground">{t("Admin.Returns.feeIncluded").replace("{n}", feeRefund.toFixed(2))}</li>}
    </ul>
  );
}
