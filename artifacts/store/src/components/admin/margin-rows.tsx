import { formatAzn } from "@/lib/format-money";
import type { TranslationKey } from "@/lib/i18n/messages";
import type { MobileRow } from "./MobileRows";

interface MarginLine { units_sold: number; revenue: number; cogs: number; gross_margin: number; margin_percent: number }

/** A margin line's percent, or "—" when no cost was kept for what sold (the margin would read as 100%). */
export function marginPercentText(r: MarginLine): string {
  return Number(r.cogs) <= 0 && Number(r.revenue) > 0 ? "—" : `${Number(r.margin_percent).toFixed(1)}%`;
}

// Pul audit 2026-12-24: on a phone a product or category of the margin report is two lines, its margin and percent on
// the right, units and revenue under the name, instead of an 8-column table scrolled sideways.
export function marginMobileRow(t: (key: TranslationKey) => string, title: string, r: MarginLine): MobileRow {
  const tone = r.gross_margin >= 0 ? "text-success" : "text-destructive";
  return {
    title,
    amount: <span className={tone}>{formatAzn(r.gross_margin)}</span>,
    aside: <span className={`text-[13px] font-medium tabular-nums ${tone}`}>{marginPercentText(r)}</span>,
    meta: [`${t("Admin.Margins.unitsSold")}: ${r.units_sold}`, `${t("Admin.Margins.revenue")}: ${formatAzn(r.revenue)}`],
  };
}
