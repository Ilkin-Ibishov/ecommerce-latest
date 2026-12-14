import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Heart, LogOut } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

export type AccountTab = "orders" | "profile" | "address";

export const ACCOUNT_TABS: AccountTab[] = ["orders", "profile", "address"];

interface AccountNavProps {
  name: string;
  phone: string;
  tab: AccountTab;
  onTab: (tab: AccountTab) => void;
  ordersCount: number | null;
  locale: string;
  onSignOut: () => void;
}

/**
 * Account sections. Desktop: a quiet column on the left with the greeting, the sections as soft pills and
 * "Sign out" under them. Phone and tablet: the greeting on top and the sections as tabs with an ink
 * underline that slides to the chosen tab.
 */
export function AccountNav({ name, phone, tab, onTab, ordersCount, locale, onSignOut }: AccountNavProps) {
  const { t } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);
  const labels: Record<AccountTab, string> = {
    orders: t("Profile.myOrders"),
    profile: t("Profile.personalInfo"),
    address: t("Profile.defaultAddress"),
  };

  useLayoutEffect(() => {
    const measure = () => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
      if (el) setBar({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [tab, ordersCount]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    const next = ACCOUNT_TABS[(ACCOUNT_TABS.indexOf(tab) + step + ACCOUNT_TABS.length) % ACCOUNT_TABS.length];
    onTab(next);
    listRef.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };

  return (
    <nav aria-label={t("StoreBuy.account.sections")} className="flex flex-col gap-4 lg:sticky lg:top-24 lg:gap-1">
      <div className="flex items-start justify-between gap-3 lg:block lg:pb-5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="truncate text-2xl font-bold tracking-tight text-ink lg:font-semibold">
            {t("StoreBuy.account.hello").replace("{name}", name)}
          </p>
          {phone && <p className="tabular text-sm text-muted-foreground">{phone}</p>}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="d-press inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[10px] border border-input px-3 text-sm font-medium text-ink hover:border-destructive hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
        >
          <LogOut size={15} aria-hidden="true" />
          {t("Profile.signOut")}
        </button>
      </div>

      <div className="-mx-4 flex overflow-x-auto border-b border-border px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-col lg:overflow-visible lg:border-0 lg:px-0">
        <div ref={listRef} role="tablist" onKeyDown={onKeyDown} className="relative flex gap-6 lg:flex-col lg:gap-1">
          {ACCOUNT_TABS.map((key) => {
            const selected = key === tab;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                data-tab={key}
                id={`account-tab-${key}`}
                aria-selected={selected}
                aria-controls={`account-panel-${key}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTab(key)}
                className={cn(
                  "flex h-11 shrink-0 items-center justify-between gap-3 whitespace-nowrap text-[15px] transition-colors duration-[120ms] ease-d",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm lg:rounded-[10px] lg:px-3.5",
                  selected ? "font-semibold text-ink lg:bg-secondary" : "font-medium text-muted-foreground hover:text-ink lg:hover:bg-muted",
                )}
              >
                {labels[key]}
                {key === "orders" && ordersCount !== null && ordersCount > 0 && (
                  <span className="tabular text-[13px] font-normal text-muted-foreground">{ordersCount}</span>
                )}
              </button>
            );
          })}
          {bar && (
            <span
              aria-hidden="true"
              className="absolute bottom-0 left-0 h-0.5 rounded-full bg-ink transition-[transform,width] duration-[220ms] ease-d motion-reduce:transition-none lg:hidden"
              style={{ width: bar.w, transform: `translateX(${bar.x}px)` }}
            />
          )}
        </div>
        <Link
          href={`/${locale}/wishlist`}
          className="ml-6 flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-sm text-[15px] font-medium text-muted-foreground transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:ml-0 lg:rounded-[10px] lg:px-3.5 lg:hover:bg-muted"
        >
          <Heart size={15} aria-hidden="true" className="lg:hidden" />
          {t("Common.wishlist")}
        </Link>
      </div>

      <button
        type="button"
        onClick={onSignOut}
        className="mt-4 hidden h-11 items-center gap-2 rounded-[10px] px-3.5 text-left text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex"
      >
        <LogOut size={15} aria-hidden="true" />
        {t("Profile.signOut")}
      </button>
    </nav>
  );
}
