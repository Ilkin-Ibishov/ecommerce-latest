import type { CSSProperties } from "react";
import { Link } from "wouter";
import { CheckCircle2, Phone } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { Skeleton } from "@/components/ui/skeleton";
import type { QueueItem, QueueTone } from "./queue-items";

const DOT: Record<QueueTone, string> = {
  urgent: "bg-destructive",
  warn: "bg-warning",
  calm: "bg-subtle",
};

/** "Waiting for you": one hairline row per job, most urgent first, with the one button it needs. */
export function TodayQueue({
  items, loading, signalsFailed,
}: { items: QueueItem[]; loading: boolean; signalsFailed: boolean }) {
  const { t } = useI18n();
  const showSkeleton = useDelayedFlag(loading);
  return (
    <section aria-labelledby="today-queue" className="flex min-w-0 flex-col">
      <div className="flex items-baseline justify-between gap-3 pb-2.5">
        <h2 id="today-queue" className="text-xl font-semibold tracking-[-0.02em] text-ink">{t("Admin.Shell.todayQueueTitle")}</h2>
        <span className="text-[13px] text-muted-foreground">{t("Admin.Shell.todayQueueSub")}</span>
      </div>
      <div className={cn("border-t border-border", loading && "min-h-[216px]")}>
        {loading ? (
          showSkeleton && [0, 1, 2].map((i) => (
            <div key={i} className="flex min-h-[72px] items-center gap-3.5 border-b border-border px-2 py-3.5">
              <Skeleton className="size-2 shrink-0 rounded-full" />
              <div className="flex flex-1 flex-col gap-1.5"><Skeleton className="h-4 w-2/3 rounded-md" /><Skeleton className="h-3.5 w-1/2 rounded-md" /></div>
              <Skeleton className="h-9 w-16 rounded-lg" />
            </div>
          ))
        ) : items.length === 0 ? (
          <div className="d-rise flex items-start gap-3 px-2 py-7">
            <CheckCircle2 size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-success" />
            <div className="flex flex-col gap-1">
              <strong className="text-base font-semibold text-success">{t("Admin.Shell.todayAllDone")}</strong>
              <span className="text-sm text-muted-foreground">{t("Admin.Shell.todayAllDoneText")}</span>
            </div>
          </div>
        ) : (
          <ul>
            {items.map((item, i) => (
              <li
                key={item.id}
                style={{ "--i": i } as CSSProperties}
                className="d-rise grid min-h-[72px] grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-3.5 border-b border-border px-2 py-3.5 transition-colors duration-(--d-touch) hover:bg-muted"
              >
                <span aria-hidden="true" className={cn("size-2 rounded-full", DOT[item.tone])} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[15px] font-medium text-ink md:flex-nowrap">
                    <span className="max-w-full truncate">{item.title}</span>
                    {item.amount && <span className="tabular shrink-0 font-semibold">{item.amount}</span>}
                  </span>
                  <span className="line-clamp-2 text-[13px] text-muted-foreground md:line-clamp-1">{item.meta}</span>
                </span>
                <span className="flex gap-1.5">
                  {item.phone && (
                    <a
                      href={`tel:${item.phone}`}
                      aria-label={`${t("Admin.Shell.todayCall")} ${item.phone}`}
                      className="d-press flex size-11 items-center justify-center rounded-lg border border-input text-ink hover:bg-background md:h-9 md:w-auto md:gap-1.5 md:px-3"
                    >
                      <Phone size={16} aria-hidden="true" className="md:hidden" />
                      <span aria-hidden="true" className="text-[13px] font-medium max-md:hidden">{t("Admin.Shell.todayCall")}</span>
                    </a>
                  )}
                  <Link
                    href={item.href}
                    aria-label={`${t(item.actionKey)}: ${[item.title, item.amount].filter(Boolean).join(" · ")}`}
                    className="d-press flex h-11 items-center whitespace-nowrap rounded-lg bg-foreground px-3.5 text-[13px] font-medium text-background hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:h-9 md:px-3"
                  >
                    {t(item.actionKey)}
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        )}
        {!loading && signalsFailed && (
          <p className="px-2 pt-3 text-[13px] text-muted-foreground">{t("Admin.Shell.todaySignalsFailed")}</p>
        )}
      </div>
    </section>
  );
}
