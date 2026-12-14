import { Link } from "wouter";
import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

function greetingKey(hour: number): string {
  if (hour >= 5 && hour < 12) return "Admin.Shell.todayMorning";
  if (hour >= 12 && hour < 18) return "Admin.Shell.todayDay";
  return "Admin.Shell.todayEvening";
}

function todayLabel(locale: string, now: Date): string {
  try {
    return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(now);
  }
}

/**
 * Greeting, today's date and how many things wait, then the two everyday buttons. The page
 * heading also carries the screen's name for screen readers ("Dashboard · Good morning").
 */
export function TodayHeader({ waiting, loading }: { waiting: number; loading: boolean }) {
  const { t, locale } = useI18n();
  const now = new Date();
  const date = todayLabel(locale, now);
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-ink md:text-[32px]">
          <span className="sr-only">{t("Admin.Dashboard.title")} · </span>
          {t(greetingKey(now.getHours()))}
        </h1>
        <p className="text-[15px] text-muted-foreground">
          <span className="first-letter:uppercase">{date}</span>
          {!loading && (
            <>
              {" · "}
              <span className="font-medium text-ink tabular-nums">
                {waiting > 0
                  ? t("Admin.Shell.todayWaiting").replace("{count}", String(waiting))
                  : t("Admin.Shell.todayNothingWaiting")}
              </span>
            </>
          )}
        </p>
      </div>
      <div className="flex gap-2.5 max-md:hidden">
        <Link
          href="/admin/orders"
          className="d-press flex h-11 items-center rounded-[10px] border border-input px-4 text-[15px] font-medium text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("Admin.Nav.orders")}
        </Link>
        <Link
          href="/admin/counter"
          className="d-press flex h-11 items-center gap-2 rounded-[10px] bg-primary px-[18px] text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Plus size={18} strokeWidth={2.2} aria-hidden="true" />
          {t("Admin.Shell.todayNewSale")}
        </Link>
      </div>
    </header>
  );
}
