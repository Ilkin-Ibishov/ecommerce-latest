import { useRef } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { SlidingIndicator } from "@/components/ui/sliding-indicator";
import type { NavPage } from "./useHeaderPages";

export interface HeaderLink {
  href: string;
  label: string;
}

/** Links of the header and the menu drawer, in one order: products, categories, then header pages. */
export function useHeaderLinks(locale: string, pages: NavPage[]): HeaderLink[] {
  const { t } = useI18n();
  return [
    { href: `/${locale}/products`, label: t("Header.products") },
    { href: `/${locale}/categories`, label: t("Header.categories") },
    ...pages.map((page) => ({
      href: page.slug === "delivery" ? `/${locale}/policies/delivery` : `/${locale}/page/${page.slug}`,
      label: page.title,
    })),
  ];
}

export function isActiveLink(location: string, href: string): boolean {
  return location === href || location.startsWith(`${href}/`);
}

/**
 * Desktop links (lg and up). The current page is ink and medium weight; a 2 px ink line slides
 * under it when the page changes, and other links get a thin underline on hover.
 */
export function HeaderNav({ links, locale }: { links: HeaderLink[]; locale: string }) {
  const [location] = useLocation();
  const search = useSearch();
  const { t } = useI18n();
  const navRef = useRef<HTMLElement>(null);
  const saleHref = `/${locale}/products?sale=true`;
  const isSale = location === `/${locale}/products` && new URLSearchParams(search).get("sale") === "true";
  const navLinks: Array<HeaderLink & { isSale?: boolean }> = [
    ...links,
    { href: saleHref, label: t("HomePage.sections.onSale"), isSale: true },
  ];
  const activeIndex = isSale
    ? navLinks.length - 1
    : navLinks.findIndex((l) => !l.isSale && isActiveLink(location, l.href));
  const line = useSlidingIndicator(navRef, activeIndex);

  return (
    <nav
      ref={navRef}
      aria-label={t("StoreChrome.header.mainNav")}
      className="relative hidden min-w-0 flex-1 items-center gap-6 overflow-x-auto [scrollbar-width:none] lg:flex"
    >
      {navLinks.map((link, i) => {
        const active = i === activeIndex;
        return (
          <Link
            key={link.href}
            href={link.href}
            data-slide-item=""
            aria-current={active ? "page" : undefined}
            className={cn(
              "whitespace-nowrap rounded-sm py-2 text-[15px] transition-colors duration-200 ease-d",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              link.isSale
                ? cn("font-medium text-destructive", !active && "d-link")
                : active
                  ? "font-medium text-foreground"
                  : "d-link text-text-2 hover:text-foreground",
            )}
          >
            {link.label}
          </Link>
        );
      })}
      <SlidingIndicator rect={line} />
    </nav>
  );
}
