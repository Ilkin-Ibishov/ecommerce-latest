import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import type { MessageKey } from "@/lib/i18n/messages/schema";
import type { NeedsYouItem } from "./types";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { seesNeedsYou } from "@/pages/admin/admin-layout/useNeedsYouCounts";

const LINKS_BY_KEY: Record<string, string> = {
  counter_needs_owner: "/admin/counter/sales",
  orders_pending: "/admin/orders",
  low_stock: "/admin/inventory?filter=low_stock",
  holds_overdue: "/admin/reservations",
  reviews_pending: "/admin/comments",
};

interface NeedsYouSectionProps {
  items: NeedsYouItem[];
}

export function NeedsYouSection({ items }: NeedsYouSectionProps) {
  const { t } = useI18n();
  const { can, isOwner } = useAdminRole();
  // #541 (§10.3): an item shows only to holders of its keys (the API filters too; an old API does not).
  const activeItems = items.filter((item) => item.count > 0 && seesNeedsYou(item.key, can, isOwner));

  return (
    <section className="space-y-3" aria-labelledby="needs-you-heading">
      <h2 id="needs-you-heading" className="text-lg font-semibold tracking-[-0.02em] text-ink">
        {t("Notifications.needsYouTitle")}
      </h2>

      {activeItems.length === 0 ? (
        <div className="rounded-2xl bg-muted p-6 text-center text-sm text-muted-foreground">
          {t("Notifications.needsYouEmpty")}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {activeItems.map((item) => {
            const link = LINKS_BY_KEY[item.key] ?? "/admin";
            const labelKey = `Notifications.${item.key}` as MessageKey;
            return (
              <Link
                key={item.key}
                href={link}
                className="d-press block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <article className="flex min-h-16 items-center justify-between gap-3 rounded-2xl bg-muted p-4 transition-colors duration-[120ms] hover:bg-secondary">
                  <span className="text-sm font-medium text-ink">{t(labelKey)}</span>
                  <span className="tabular inline-flex min-w-7 items-center justify-center rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-destructive-foreground">
                    {item.count}
                  </span>
                </article>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
