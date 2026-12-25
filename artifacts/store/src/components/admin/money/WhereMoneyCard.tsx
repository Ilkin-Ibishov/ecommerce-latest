import type { ReactNode } from "react";
import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import type { MoneyPlaces } from "./money-places";

interface Line { key: string; label: string; value: number | null; hint?: ReactNode; href: string }

// "Pul haradadır" (Pul audit 2026-12-24, Pul v2): the owner's money right now, in two groups. "Əlimizdə" is money the
// shop holds (the till, the bank); "Gələcək" is the shop's money that is not in hand yet (card money on its way to the
// bank, cash couriers hold for delivered orders, what customers owe). Each line opens the page where it is dealt with.
// The data comes from useMoneyPlaces, so the page loads it once for this card and "Sizdən gözləyir".
export function WhereMoneyCard({ places }: { places: MoneyPlaces }) {
  const { t } = useI18n();
  const { box, bank, couriers, debts } = places;
  const courierTotal = couriers?.items.reduce((s, c) => s + Math.round(c.total * 100), 0) ?? 0;
  const courierOrders = couriers?.items.reduce((s, c) => s + c.orders, 0) ?? 0;
  const debtors = debts?.items.filter((c) => c.balance > 0).length ?? 0;

  const inHand: Line[] = [
    { key: "cash", label: t("Admin.Money.whereCash"), href: "/admin/cash",
      value: box?.started ? Number(box.expected ?? 0) : null, hint: box && !box.started ? t("Admin.Money.cashNotStarted") : undefined },
    { key: "bank", label: t("Admin.Money.whereBank"), href: "#bank",
      value: bank?.started ? Number(bank.expected_in_bank ?? 0) : null, hint: bank && !bank.started ? t("Admin.Money.whereBankNotStarted") : undefined },
  ];
  const coming: Line[] = [
    ...(bank?.started && Number(bank.in_transit ?? 0) > 0
      ? [{ key: "transit", label: t("Admin.Money.whereTransit"), href: "#bank", value: Number(bank.in_transit) }] : []),
    ...(courierTotal > 0 && couriers ? [{
      key: "couriers", label: t("Admin.Money.whereCouriers"), href: "/admin/money/receivable", value: courierTotal / 100,
      hint: t("Admin.Money.whereCouriersHint").replace("{n}", String(courierOrders))
        .replace("{names}", couriers.items.slice(0, 3).map((c) => c.full_name).join(", ")),
    }] : []),
    ...(debts && debts.open_debt > 0 ? [{
      key: "debts", label: t("Admin.Money.whereDebts"), href: "/admin/money/receivable", value: debts.open_debt,
      hint: debtors > 0 ? t("Admin.MoneyV2.whereDebtsHint").replace("{n}", String(debtors)) : undefined,
    }] : []),
  ];
  const sum = (lines: Line[]) => lines.reduce((s, l) => s + Math.round((l.value ?? 0) * 100), 0) / 100;
  const total = sum(inHand) + sum(coming);

  const rowClass = "flex min-h-12 items-center gap-3 py-2.5 hover:text-ink";
  const inner = (l: Line) => (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-ink">{l.label}</span>
        {l.hint && <span className="block text-[13px] leading-snug text-muted-foreground">{l.hint}</span>}
      </span>
      {l.value !== null && <Money value={l.value} className="font-semibold text-ink" />}
      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-subtle" />
    </>
  );
  const group = (id: string, title: string, lines: Line[]) => lines.length > 0 && (
    <div className="mt-4">
      <p id={id} className="flex justify-between gap-3 text-[13px] font-semibold text-muted-foreground">
        <span>{title}</span><Money value={sum(lines)} />
      </p>
      <ul aria-labelledby={id} className="divide-y divide-border">
        {lines.map((l) => (
          <li key={l.key}>
            {/* A hash link stays on this page (the bank panel below); the rest open their page. */}
            {l.href.startsWith("#") ? <a href={l.href} className={rowClass}>{inner(l)}</a>
              : <Link href={l.href} className={rowClass}>{inner(l)}</Link>}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <section aria-labelledby="where-money-title" className="d-rise rounded-2xl bg-muted p-4 text-sm md:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="where-money-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Money.whereTitle")}</h2>
        <span className="flex items-baseline gap-2">
          <span className="text-[13px] text-muted-foreground">{t("Admin.Money.whereTotal")}</span>
          <Money value={total} className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink" />
        </span>
      </div>
      {group("where-in-hand", t("Admin.MoneyV2.whereInHand"), inHand)}
      {group("where-coming", t("Admin.MoneyV2.whereComing"), coming)}
      {couriers && !couriers.complete && <p className="mt-2 text-[13px] text-muted-foreground">{t("Admin.Money.whereCouriersPartial")}</p>}
    </section>
  );
}
