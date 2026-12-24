import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import { cashGet, type CashBoxState } from "../cash/cash-api";
import { fetchCourierHeld, type CourierHeld } from "../cash/courier-held";
import { fetchStoreDebtCap } from "../counter/till-customers";
import type { BankState } from "./money-api";

// "Pul haradadır" (Pul audit 2026-12-24): the owner's money right now, in one place: the till, the bank, card money
// on its way to the bank, cash couriers still hold for delivered orders, and what customers owe. Each line opens
// the page where it is dealt with. It replaces the till-only card on the money page.
export function WhereMoneyCard({ bank, refresh }: { bank: BankState | null; refresh: unknown }) {
  const { t } = useI18n();
  const [box, setBox] = useState<CashBoxState | null>(null);
  const [couriers, setCouriers] = useState<{ items: CourierHeld[]; complete: boolean } | null>(null);
  const [debt, setDebt] = useState<number | null>(null);
  useEffect(() => {
    cashGet<CashBoxState>("/admin/cash/box").then(setBox).catch(() => setBox(null));
    fetchCourierHeld().then(setCouriers).catch(() => setCouriers(null));
    fetchStoreDebtCap().then((d) => setDebt(d ? d.open_debt : null)).catch(() => setDebt(null));
  }, [refresh]);

  const courierTotal = couriers?.items.reduce((s, c) => s + Math.round(c.total * 100), 0) ?? 0;
  const courierOrders = couriers?.items.reduce((s, c) => s + c.orders, 0) ?? 0;
  const lines: { key: string; label: string; value: number | null; hint?: ReactNode; href: string }[] = [
    { key: "cash", label: t("Admin.Money.whereCash"), href: "/admin/cash",
      value: box?.started ? Number(box.expected ?? 0) : null, hint: box && !box.started ? t("Admin.Money.cashNotStarted") : undefined },
    { key: "bank", label: t("Admin.Money.whereBank"), href: "#bank",
      value: bank?.started ? Number(bank.expected_in_bank ?? 0) : null, hint: bank && !bank.started ? t("Admin.Money.whereBankNotStarted") : undefined },
    ...(bank?.started && Number(bank.in_transit ?? 0) > 0
      ? [{ key: "transit", label: t("Admin.Money.whereTransit"), href: "#bank", value: Number(bank.in_transit) }] : []),
    ...(courierTotal > 0 ? [{
      key: "couriers", label: t("Admin.Money.whereCouriers"), href: "/admin/cash/courier", value: courierTotal / 100,
      hint: t("Admin.Money.whereCouriersHint").replace("{n}", String(courierOrders))
        .replace("{names}", couriers!.items.slice(0, 3).map((c) => c.full_name).join(", ")),
    }] : []),
    ...(debt && debt > 0 ? [{ key: "debts", label: t("Admin.Money.whereDebts"), href: "/admin/counter/debts", value: debt }] : []),
  ];
  const rowClass = "flex min-h-12 items-center gap-3 py-2.5 hover:text-ink";
  const inner = (l: (typeof lines)[number]) => (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-ink">{l.label}</span>
        {l.hint && <span className="block text-[13px] leading-snug text-muted-foreground">{l.hint}</span>}
      </span>
      {l.value !== null && <Money value={l.value} className="font-semibold text-ink" />}
      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-subtle" />
    </>
  );
  const total = lines.reduce((s, l) => s + Math.round((l.value ?? 0) * 100), 0) / 100;
  return (
    <section aria-labelledby="where-money-title" className="d-rise rounded-2xl bg-muted p-4 text-sm md:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="where-money-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Money.whereTitle")}</h2>
        <span className="flex items-baseline gap-2">
          <span className="text-[13px] text-muted-foreground">{t("Admin.Money.whereTotal")}</span>
          <Money value={total} className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink" />
        </span>
      </div>
      <ul className="mt-3 divide-y divide-border">
        {lines.map((l) => (
          <li key={l.key}>
            {/* A hash link stays on this page (the bank panel below); the rest open their page. */}
            {l.href.startsWith("#") ? <a href={l.href} className={rowClass}>{inner(l)}</a>
              : <Link href={l.href} className={rowClass}>{inner(l)}</Link>}
          </li>
        ))}
      </ul>
      {couriers && !couriers.complete && <p className="mt-2 text-[13px] text-muted-foreground">{t("Admin.Money.whereCouriersPartial")}</p>}
    </section>
  );
}
