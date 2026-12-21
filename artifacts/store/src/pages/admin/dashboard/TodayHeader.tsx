import { Link } from "wouter";
import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { dButtonVariants } from "@/components/ui/button";

function greetingKey(hour: number): string {
  if (hour >= 5 && hour < 12) return "Admin.Shell.todayMorning";
  if (hour >= 12 && hour < 18) return "Admin.Shell.todayDay";
  return "Admin.Shell.todayEvening";
}

const AZ_MONTHS = [
  "yanvar",
  "fevral",
  "mart",
  "aprel",
  "may",
  "iyun",
  "iyul",
  "avqust",
  "sentyabr",
  "oktyabr",
  "noyabr",
  "dekabr",
] as const;

export function todayLabel(locale: string, now: Date): string {
  if (locale === "az") {
    return `${now.getDate()} ${AZ_MONTHS[now.getMonth()]}`;
  }
  try {
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en", { day: "numeric", month: "long" }).format(now);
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
    <AdminPageHeader
      title={
        <>
          <span className="sr-only">{t("Admin.Dashboard.title")} · </span>
          {t(greetingKey(now.getHours()))}
        </>
      }
      subtitle={
        <>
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
        </>
      }
      actions={
        <div className="flex gap-2.5 max-md:hidden">
          <Link
            href="/admin/orders"
            className={dButtonVariants({ variant: "outline", className: "min-h-11 text-[15px]" })}
          >
            {t("Admin.Nav.orders")}
          </Link>
          <Link
            href="/admin/counter"
            className={dButtonVariants({ className: "min-h-11 px-[18px] text-[15px] [&_svg]:size-[18px]" })}
          >
            <Plus size={18} strokeWidth={2.2} aria-hidden="true" />
            {t("Admin.Shell.todayNewSale")}
          </Link>
        </div>
      }
    />
  );
}
