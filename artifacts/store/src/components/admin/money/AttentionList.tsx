import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { dButtonVariants } from "@/components/ui/button";
import { buildAttention } from "./attention";
import type { MoneyPlaces } from "./money-places";

// "Sizdən gözləyir" (Pul v2): up to three cards, each with what is wrong in plain words and the one step that fixes it.
// Nothing shows on a day with nothing to look at. Used on the money page and on "Bu gün".
export function AttentionList({ places, linesWithoutCost, className, title }: {
  places: MoneyPlaces; linesWithoutCost?: number; className?: string;
  /** #943 A7: Bu gün names this list apart from its own "Təcili işlər" queue. */
  title?: string;
}) {
  const { t } = useI18n();
  const items = buildAttention(t, places, { linesWithoutCost });
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="money-attention-title" className={cn("space-y-3", className)}>
      <h2 id="money-attention-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{title ?? t("Admin.MoneyV2.attnTitle")}</h2>
      <ul className="grid gap-2 md:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] md:gap-3">
        {items.map((it) => (
          <li key={it.key} className={cn(
            "flex items-center gap-3 rounded-xl px-4 py-3 md:flex-col md:items-start md:gap-3",
            it.tone === "danger" ? "bg-destructive/10" : "bg-warning/10",
          )}>
            <span className="min-w-0 flex-1">
              <strong className={cn("block text-sm font-semibold", it.tone === "danger" ? "text-destructive-text" : "text-warning-text")}>{it.title}</strong>
              <span className="block text-[13px] leading-snug text-muted-foreground">{it.meta}</span>
            </span>
            {/* A link with a hash stays on its page (the bank panel); the rest open their page. */}
            {it.href.includes("#")
              ? <a href={it.href} className={cn(dButtonVariants({ variant: "outline" }), "shrink-0 bg-background")}>{it.action}</a>
              : <Link href={it.href} className={cn(dButtonVariants({ variant: "outline" }), "shrink-0 bg-background")}>{it.action}</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}
