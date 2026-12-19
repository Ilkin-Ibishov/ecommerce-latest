/**
 * Platform console frame (board 44 "Platforma idarəsi", design D): a dark menu on the left with the
 * Satio wordmark, the console pages and the count of "I paid" claims to check; the page on the right.
 * On a phone the menu sits on top and scrolls sideways.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { DesignScope } from "@/components/design/DesignScope";
import { SatioWordmark } from "@/components/design/SatioWordmark";
import { useI18n } from "@/lib/i18n/context";
import { loadPending } from "@/lib/platform/plan-payments";

interface NavItem {
  href: string;
  key: "stores" | "planPayments" | "plans" | "billing" | "analytics";
}

const NAV: NavItem[] = [
  { href: "/platform", key: "stores" },
  { href: "/platform/plan-payments", key: "planPayments" },
  { href: "/platform/plans", key: "plans" },
  { href: "/platform/billing", key: "billing" },
  { href: "/platform/analytics", key: "analytics" },
];

/** "/platform" also owns the store pages under /platform/stores. */
export function isCurrent(href: string, path: string): boolean {
  if (href === "/platform") return path === "/platform" || path.startsWith("/platform/stores");
  return path === href || path.startsWith(`${href}/`);
}

/** Claims ("I paid") that wait for the owner; null while unknown, so the menu shows no number. */
function useClaimCount(path: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    loadPending()
      .then((rows) => live && setCount(rows.filter((r) => r.status === "claimed").length))
      .catch(() => live && setCount(null));
    return () => {
      live = false;
    };
  }, [path]);
  return count;
}

export function PlatformShell({ children, onSignOut }: { children: ReactNode; onSignOut?: () => void }) {
  const { t } = useI18n();
  const [path] = useLocation();
  const claims = useClaimCount(path);

  return (
    <div className="platform-console flex min-h-screen flex-col bg-background text-foreground md:flex-row">
      <DesignScope />
      <nav
        aria-label={t("PlatformConsole.nav.label")}
        className="platform-nav flex flex-none flex-col gap-1 px-3 py-4 md:min-h-screen md:w-[220px] md:py-5"
      >
        <span className="flex items-end gap-2.5 px-2 pb-3 md:pb-[18px]">
          <SatioWordmark label="satio" className="text-2xl text-white" />
          <span className="platform-nav-sub pb-px text-[13px]">{t("PlatformConsole.nav.brandSuffix")}</span>
        </span>
        <div className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
          {NAV.map((item) => {
            const current = isCurrent(item.href, path);
            const count = item.key === "planPayments" && claims ? claims : null;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={current ? "page" : undefined}
                className="platform-nav-link flex h-[38px] shrink-0 items-center justify-between gap-3 rounded-lg px-2.5 text-sm transition-colors"
              >
                {t(`PlatformConsole.nav.${item.key}`)}
                {count !== null && <span className="platform-nav-count text-xs tabular-nums">{count}</span>}
              </Link>
            );
          })}
        </div>
        <span className="hidden flex-1 md:block" />
        <p className="platform-nav-note hidden px-2.5 text-xs leading-normal md:block">
          {t("PlatformConsole.nav.ownerOnly")}
        </p>
        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className="platform-nav-link mt-1 flex h-[38px] items-center rounded-lg px-2.5 text-left text-sm"
          >
            {t("PlatformConsole.nav.signOut")}
          </button>
        )}
      </nav>
      <main className="min-w-0 flex-1 px-4 pb-12 pt-6 md:px-8 md:pt-7">{children}</main>
    </div>
  );
}
