import { useRef } from "react";
import { Link, useLocation } from "wouter";
import { Home, LayoutGrid, Search, ShoppingBag, User } from "lucide-react";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { CartCountBadge } from "./header/CartIconButton";

interface MobileBottomNavProps {
  locale: string;
  onSearchClick: () => void;
  onCartClick: () => void;
  onAccountClick: () => void;
}

const ITEM =
  "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-xs transition-colors duration-200 ease-d " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&>svg]:transition-transform active:[&>svg]:scale-90";

/**
 * Phone bottom bar (Mobile board). The current tab is ink and semibold with a short ink line
 * that slides over it; the others are quiet grey. Sits above the home indicator (safe area).
 */
export default function MobileBottomNav({
  locale,
  onSearchClick,
  onCartClick,
  onAccountClick,
}: MobileBottomNavProps) {
  const [location] = useLocation();
  const { itemCount } = useCart();
  const { t } = useI18n();
  const barRef = useRef<HTMLDivElement>(null);

  const isActive = (path: string) => location === path || location.startsWith(path + "/");
  const homeActive = location === `/${locale}`;
  const productsActive = isActive(`/${locale}/products`);
  const line = useSlidingIndicator(barRef, homeActive ? 0 : productsActive ? 1 : -1);
  const tone = (active: boolean) => (active ? "font-semibold text-foreground" : "font-medium text-muted-foreground");

  return (
    <nav
      aria-label={t("StoreChrome.bottomNav.label")}
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <div ref={barRef} className="relative flex h-16 items-stretch">
        {line && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-0.5 rounded-full bg-foreground motion-safe:transition-transform motion-safe:duration-[260ms] motion-safe:ease-d"
            style={{ width: 24, transform: `translateX(${line.x + line.width / 2 - 12}px)` }}
          />
        )}
        <Link href={`/${locale}`} data-slide-item="" aria-current={homeActive ? "page" : undefined} className={cn(ITEM, tone(homeActive))}>
          <Home size={22} strokeWidth={homeActive ? 2 : 1.75} aria-hidden="true" />
          <span>{t("MobileBottomNav.home")}</span>
        </Link>

        <Link href={`/${locale}/products`} data-slide-item="" aria-current={productsActive ? "page" : undefined} className={cn(ITEM, tone(productsActive))}>
          <LayoutGrid size={22} strokeWidth={productsActive ? 2 : 1.75} aria-hidden="true" />
          <span>{t("MobileBottomNav.products")}</span>
        </Link>

        <button type="button" onClick={onSearchClick} className={cn(ITEM, tone(false), "hover:text-foreground")}>
          <Search size={22} strokeWidth={1.75} aria-hidden="true" />
          <span>{t("MobileBottomNav.search")}</span>
        </button>

        <button type="button" onClick={onCartClick} className={cn(ITEM, tone(false), "hover:text-foreground")}>
          <span className="relative">
            <ShoppingBag size={22} strokeWidth={1.75} aria-hidden="true" />
            <CartCountBadge count={itemCount} className="-right-2.5 -top-1.5" />
          </span>
          <span>{t("MobileBottomNav.cart")}</span>
        </button>

        <button type="button" onClick={onAccountClick} className={cn(ITEM, tone(false), "hover:text-foreground")}>
          <User size={22} strokeWidth={1.75} aria-hidden="true" />
          <span>{t("MobileBottomNav.account")}</span>
        </button>
      </div>
    </nav>
  );
}
