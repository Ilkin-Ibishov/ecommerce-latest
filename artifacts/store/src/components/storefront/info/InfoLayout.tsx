import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

const INFO_LINKS = [
  { slug: "delivery", key: "StoreBuy.info.delivery" },
  { slug: "returns", key: "StoreBuy.info.returns" },
  { slug: "terms", key: "StoreBuy.info.terms" },
] as const;

/**
 * Shared frame for the shop's info pages (Info board): side list of policy pages
 * on desktop, a scrollable chip row on phone, and a readable 680px text column.
 */
export function InfoLayout({ locale, title, lead, children }: {
  locale: string;
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [path] = useLocation();

  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 pb-16 pt-6 sm:px-6 sm:pt-10 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-14 lg:pt-14">
      <nav aria-label={t("StoreBuy.info.navLabel")} className="d-fade -mx-4 mb-8 sm:mx-0 lg:mb-0">
        <ul className="flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:px-0 lg:sticky lg:top-24 lg:flex-col lg:gap-1 lg:overflow-visible">
          {INFO_LINKS.map((link) => {
            const href = `/${locale}/policies/${link.slug}`;
            const active = path === href;
            return (
              <li key={link.slug} className="shrink-0">
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center whitespace-nowrap rounded-full border px-4 text-[15px] transition-colors duration-[120ms] ease-d",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    "lg:rounded-[10px] lg:border-transparent lg:px-3.5",
                    active
                      ? "border-ink bg-ink font-semibold text-background lg:bg-secondary lg:text-ink"
                      : "border-input text-text-2 hover:border-ink/40 hover:text-ink lg:hover:bg-muted",
                  )}
                >
                  {t(link.key)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <article className="d-rise min-w-0 max-w-[680px]">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight text-ink sm:text-[36px]">{title}</h1>
        {lead && <p className="mt-3 text-[17px] leading-relaxed text-muted-foreground">{lead}</p>}
        <div className="mt-8">{children}</div>
      </article>
    </div>
  );
}
