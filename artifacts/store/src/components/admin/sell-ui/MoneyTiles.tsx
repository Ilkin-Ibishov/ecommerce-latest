import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import type { MoneySummary } from "@/components/admin/money/money-api";
import { StatTile } from "@/components/ui/stat-tile";

/** The three numbers the owner looks at first on "Pul": what came in, what is left after goods, what is left after all. */
export function MoneyTiles({ summary }: { summary: MoneySummary }) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
      <StatTile index={0} size="xl" className="col-span-2 md:col-span-1" label={t("Admin.SellUi.tileNetProfit")}
        value={<Money value={summary.net_profit} />} />
      <StatTile index={1} label={t("Admin.SellUi.tileRevenue")} value={<Money value={summary.revenue} />} />
      <StatTile index={2} label={t("Admin.SellUi.tileGrossProfit")} value={<Money value={summary.gross_profit} />} />
    </div>
  );
}
