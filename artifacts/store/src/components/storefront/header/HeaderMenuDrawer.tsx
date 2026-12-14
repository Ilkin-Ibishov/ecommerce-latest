import { Link } from "wouter";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { LocaleSwitcher } from "../LocaleSwitcher";
import { HeaderBrand } from "./HeaderBrand";
import { HEADER_ICON_BUTTON } from "./header-styles";
import { MenuCategoryList } from "./MenuCategoryList";
import { useMenuCategories } from "./useMenuCategories";
import type { HeaderLink } from "./HeaderNav";
import type { AccountUser } from "./AccountMenu";

const LABEL = "px-1 pb-1.5 pt-4 text-xs font-semibold text-muted-foreground";
const ROW =
  "flex min-h-11 w-full items-center rounded-[10px] px-1 text-left text-[15px] text-foreground transition-colors " +
  "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const CHIP =
  "d-press inline-flex h-10 items-center rounded-full border border-input px-3.5 text-sm font-medium text-foreground " +
  "hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Menu drawer for phones and tablets (MShopMenu board): slides in from the left, traps focus,
 * closes on Escape, on a tap outside, on the close button and on any link. Categories on top,
 * quick picks as chips, the shop's pages, then account links and the language switch.
 */
export function HeaderMenuDrawer({
  open,
  onOpenChange,
  locale,
  storeName,
  logoUrl,
  links,
  user,
  onSignIn,
  onSignOut,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: string;
  storeName: string;
  logoUrl?: string | null;
  links: HeaderLink[];
  user: AccountUser | null;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  const { categories, loading } = useMenuCategories(open);
  const close = () => onOpenChange(false);
  const pages = links.slice(2);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" aria-describedby={undefined}>
        <div className="flex items-center justify-between gap-2 border-b border-border py-2 pl-4 pr-2">
          <SheetTitle className="sr-only">{t("StoreChrome.drawer.title")}</SheetTitle>
          <HeaderBrand locale={locale} storeName={storeName} logoUrl={logoUrl} onNavigate={close} />
          <SheetClose className={HEADER_ICON_BUTTON} aria-label={t("Aria.closeMenu")}>
            <X size={20} aria-hidden="true" />
          </SheetClose>
        </div>

        <nav aria-label={t("StoreChrome.header.mainNav")} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4">
          {(loading || categories.length > 0) && (
            <>
              <p className={LABEL}>{t("Header.categories")}</p>
              <MenuCategoryList locale={locale} categories={categories} loading={loading} onNavigate={close} />
            </>
          )}

          <p className={LABEL}>{t("StoreChrome.drawer.picks")}</p>
          <div className="flex flex-wrap gap-2 px-1">
            <Link href={links[0].href} onClick={close} className={CHIP}>{t("Footer.allProducts")}</Link>
            <Link href={links[1].href} onClick={close} className={CHIP}>{t("Header.categories")}</Link>
            <Link href={`/${locale}/products?deal=true`} onClick={close} className={CHIP}>{t("Footer.dealOfDay")}</Link>
          </div>
          <Link href={`/${locale}/products?sale=true`} onClick={close} className={cn(ROW, "mt-2 font-semibold text-destructive")}>
            {t("StoreChrome.drawer.sale")}
          </Link>

          {pages.length > 0 && (
            <>
              <p className={LABEL}>{t("Footer.info")}</p>
              {pages.map((page) => (
                <Link key={page.href} href={page.href} onClick={close} className={ROW}>{page.label}</Link>
              ))}
            </>
          )}
        </nav>

        <div className="flex flex-col gap-0.5 border-t border-border px-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2">
          {user ? (
            <>
              <Link href={`/${locale}/profile`} onClick={close} className={ROW}>{t("Header.myOrders")}</Link>
              <Link href={`/${locale}/wishlist`} onClick={close} className={ROW}>{t("Header.wishlist")}</Link>
              <button type="button" onClick={() => { close(); onSignOut(); }} className={cn(ROW, "text-destructive")}>
                {t("Header.signOut")}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => { close(); onSignIn(); }} className={ROW}>{t("Header.signIn")}</button>
          )}
          <div className="flex items-center justify-between gap-3 px-1 pt-2">
            <span className="text-xs font-semibold text-muted-foreground">{t("StoreChrome.drawer.language")}</span>
            <LocaleSwitcher currentLocale={locale} variant="pills" />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
