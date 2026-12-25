import { Link } from "wouter";
import { Money } from "@/components/ui/money";
import { formatDate } from "@/lib/format-date";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import { useCashList } from "./use-cash-list";

interface CloseRow {
  id: string; kind: "start" | "close"; closed_at: string; counted_amount: number; difference: number;
  reason: string | null; closed_by_user: { full_name: string | null } | null;
}

// "Keçmiş bağlanışlar" (Pul v2, canvas P2): the last three closes under the till, so a gap shows without opening the
// history; the whole list stays on /admin/cash/history. Owner view (money.view), like the history page.
export function RecentCloses({ refresh }: { refresh: number }) {
  const { t } = useI18n();
  const { rows } = useCashList<CloseRow>("/admin/cash/closes", refresh);
  const closes = rows.filter((r) => r.kind === "close").slice(0, 3);
  if (closes.length === 0) return null;
  return (
    <section aria-labelledby="recent-closes-title" className="d-rise rounded-2xl bg-muted p-4 text-sm md:p-6">
      <h2 id="recent-closes-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.MoneyV2.recentCloses")}</h2>
      <ul className="mt-2 divide-y divide-border">
        {closes.map((r) => (
          <li key={r.id} className="flex items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">{formatDate(r.closed_at)}{r.closed_by_user?.full_name ? ` · ${r.closed_by_user.full_name}` : ""}</span>
              <span className="block text-[13px] text-muted-foreground">
                {r.reason ? t("Admin.MoneyV2.closeReason").replace("{reason}", r.reason)
                  : t("Admin.MoneyV2.closeCounted").replace("{amount}", formatAzn(r.counted_amount))}
              </span>
            </span>
            <Money value={r.difference} signed tone="auto" className="font-semibold" />
          </li>
        ))}
      </ul>
      <Link href="/admin/cash/history" className="d-link mt-3 inline-block text-[13px] font-medium text-ink">{t("Admin.MoneyV2.allHistory")} ›</Link>
    </section>
  );
}
