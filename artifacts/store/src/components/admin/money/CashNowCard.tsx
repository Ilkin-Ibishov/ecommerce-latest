import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import { cashGet, type CashBoxState } from "../cash/cash-api";

// The cash box now (S8 AC 14): the owner's expected cash, with a link to Kassa where it is counted and closed.
export function CashNowCard({ refresh }: { refresh: unknown }) {
  const { t } = useI18n();
  const [box, setBox] = useState<CashBoxState | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    cashGet<CashBoxState>("/admin/cash/box").then((b) => { setBox(b); setFailed(false); }).catch(() => setFailed(true));
  }, [refresh]);
  return (
    <section aria-labelledby="cash-now-title" className="d-rise flex flex-wrap items-end justify-between gap-3 rounded-2xl bg-muted p-4 text-sm md:p-6">
      <div>
        <h2 id="cash-now-title" className="mb-1 text-sm font-normal text-muted-foreground">{t("Admin.Money.cashNowTitle")}</h2>
        {failed ? <p className="text-muted-foreground">{t("Admin.Common.error")}</p>
          : box && !box.started ? <p className="text-muted-foreground">{t("Admin.Money.cashNotStarted")}</p>
          : box ? <Money value={box.expected ?? 0} className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink" /> : null}
      </div>
      <Link href="/admin/cash" className="d-press inline-flex min-h-11 items-center justify-center rounded-[10px] border border-input bg-background px-4 text-sm font-medium text-ink hover:bg-card md:min-h-10">{t("Admin.Money.openCashBox")}</Link>
    </section>
  );
}
