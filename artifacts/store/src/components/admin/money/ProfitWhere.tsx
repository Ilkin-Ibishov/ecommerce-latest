import { Link } from "wouter";
import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import type { MarginContributor } from "@/components/admin/MarginContributorsTable";
import { formatAzn } from "@/lib/format-money";
import type { MoneySummary } from "./money-api";

const card = "d-rise rounded-2xl bg-muted p-4 text-sm md:p-6";
const link = "d-link text-[13px] font-medium text-ink";

// "Satışın pulu harada" (canvas P4/P6): of the period's sales, what came into the till and bank and what was sold on
// debt (summary.money_in), and what couriers hold right now (not by period: the hand-over list has no period).
export function SalesMoneyCard({ summary, couriersNow }: { summary: MoneySummary; couriersNow: number | null }) {
  const { t } = useI18n();
  const debt = Number(summary.money_in.debt ?? 0);
  const came = Object.entries(summary.money_in).reduce((s, [k, v]) => (k === "debt" ? s : s + Math.round(Number(v) * 100)), 0) / 100;
  const rows = [
    { key: "in", value: came, text: t("Admin.MoneyV2.salesIn") },
    ...(couriersNow ? [{ key: "couriers", value: couriersNow, text: t("Admin.MoneyV2.salesCouriers"),
      link: { href: "/admin/money/receivable", label: t("Admin.MoneyV2.recvHandover") } }] : []),
    ...(debt > 0 ? [{ key: "debt", value: debt, text: t("Admin.MoneyV2.salesDebt"),
      link: { href: "/admin/counter/debts", label: t("Admin.MoneyV2.salesDebtsLink") } }] : []),
  ];
  return (
    <section aria-labelledby="profit-sales-title" className={card}>
      <h2 id="profit-sales-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.MoneyV2.salesTitle")}</h2>
      <ul className="mt-2 divide-y divide-border">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-baseline gap-x-2 py-2">
            <Money value={r.value} className="font-semibold text-ink" />
            <span className="text-ink">{r.text}</span>
            {r.link && <Link href={r.link.href} className={`${link} ml-auto`}>{r.link.label} ›</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// "Məhsullar" (canvas P4/P6): the one product that earned most and the one sold at a loss, as sentences, with the
// full per-product table one tap away on the margins page.
export function ProductsCard({ best, worst }: { best: MarginContributor | null; worst: MarginContributor | null }) {
  const { t } = useI18n();
  if (!best && !worst) return null;
  return (
    <section aria-labelledby="profit-products-title" className={card}>
      <h2 id="profit-products-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.MoneyV2.productsTitle")}</h2>
      <ul className="mt-2 space-y-1 text-ink">
        {best && <li>{t("Admin.MoneyV2.productsBest").replace("{name}", best.product_title).replace("{amount}", formatAzn(best.gross_margin))}</li>}
        {worst && <li className="text-destructive-text">{t("Admin.MoneyV2.productsLoss").replace("{name}", worst.product_title).replace("{amount}", formatAzn(worst.gross_margin))}</li>}
      </ul>
      <Link href="/admin/margins" className={`${link} mt-3 inline-block`}>{t("Admin.MoneyV2.productsAll")} ›</Link>
    </section>
  );
}
