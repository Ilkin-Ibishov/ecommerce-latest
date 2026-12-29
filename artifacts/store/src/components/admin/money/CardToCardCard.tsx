import { Money } from "@/components/ui/money";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n/context";
import type { MoneySummary } from "./money-api";

// Rules §6: Kartdan karta is its own method with its own box on the money page (sum per day) and its own refund
// path. It enters the bank balance at once, is never in transit, and carries no commission.
export function CardToCardCard({ summary }: { summary: MoneySummary | null }) {
  const { t } = useI18n();
  if (!summary) return null;

  const total = Number(summary.money_in?.card_to_card ?? 0);
  const refundTotal = Number(summary.refunds?.card_to_card ?? 0);
  const days = (summary.money_in_by_day ?? []).filter((d) => Number(d.by_method?.card_to_card ?? 0) > 0);

  return (
    <section aria-labelledby="card-to-card-title" className="d-rise rounded-2xl bg-muted p-4 text-sm md:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="card-to-card-title" className="text-base font-semibold tracking-[-0.01em] text-ink">
          {t("Admin.Money.inCardToCard")}
        </h2>
        <Money value={total} className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-ink" />
      </div>
      <p className="mt-1 text-[13px] text-muted-foreground">{t("Admin.Money.cardToCardHint")}</p>
      {refundTotal > 0 && (
        <p className="mt-2 flex items-center justify-between gap-3 text-[13px] text-text-2">
          <span>{t("Admin.Money.cardToCardRefunds")}</span>
          <Money value={-refundTotal} />
        </p>
      )}
      {days.length === 0 ? (
        <p className="mt-3 text-muted-foreground">{t("Admin.Money.cardToCardEmpty")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {days.map((d) => (
            <li key={d.day} className="flex items-center justify-between gap-3 py-2">
              <span className="text-text-2">{formatDate(d.day)}</span>
              <Money value={d.by_method.card_to_card ?? 0} className="font-semibold text-ink" />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
