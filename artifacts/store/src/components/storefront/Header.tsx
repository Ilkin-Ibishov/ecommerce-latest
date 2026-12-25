import { useState, useEffect, useRef, Suspense } from "react";
import { lazyPage as lazy } from "@/lib/lazy-page";
import { Link, useLocation } from "wouter";
import { Search, Menu, Heart } from "lucide-react";
import MobileBottomNav from "./MobileBottomNav";
import AnnouncementBar from "./AnnouncementBar";
import { SearchBar } from "./HeaderSearchBar";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { createClient } from "@/lib/supabase/client";
import { setSentryUser } from "@/lib/sentry";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { cn } from "@/lib/utils";
import { HeaderBrand } from "./header/HeaderBrand";
import { HeaderNav, useHeaderLinks } from "./header/HeaderNav";
import { AccountMenu } from "./header/AccountMenu";
import { CartIconButton } from "./header/CartIconButton";
import { useHeaderPages } from "./header/useHeaderPages";
import { useScrolledPast } from "./header/useScrolledPast";

const CartDrawer = lazy(() => import("./CartDrawer"));
const LoginModal = lazy(() => import("@/components/auth/LoginModal").then((m) => ({ default: m.LoginModal })));
const HeaderMenuDrawer = lazy(() => import("./header/HeaderMenuDrawer").then((m) => ({ default: m.HeaderMenuDrawer })));

import { dButtonVariants } from "@/components/ui/button";
import { D_CONTAINER } from "@/lib/design/d-classes";
/**
 * Shop window header (design D, StoreHeader board). A thin promo line, then a white sticky bar
 * with a 1 px bottom line that gains a soft shadow and blur only once the page is scrolled.
 * Desktop: brand, links with a sliding underline, a pill search that widens on focus, 44 px
 * icon buttons. Below lg a menu button opens the drawer; phones also get the bottom bar.
 */
export default function StorefrontHeader({ locale }: { locale: string }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [cartMounted, setCartMounted] = useState(false);
  const [loginMounted, setLoginMounted] = useState(false);
  const openMenu = () => { setMenuMounted(true); setMobileOpen(true); };
  const openCart = () => { setCartMounted(true); setCartOpen(true); };
  const openLogin = () => { setLoginMounted(true); setLoginOpen(true); };
  const [user, setUser] = useState<any>(null);
  const { t } = useI18n();
  const { settings, getStoreName } = useSettings();
  const headerPages = useHeaderPages(locale);
  const links = useHeaderLinks(locale, headerPages);
  const supabase = createClient();
  const sentinelRef = useRef<HTMLDivElement>(null);
  const scrolled = useScrolledPast(sentinelRef);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }: any) => {
      const nextUser = data.user ?? null;
      setUser(nextUser);
      setSentryUser(nextUser?.id ?? null);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_: any, session: any) => {
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      setSentryUser(nextUser?.id ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setSentryUser(null);
    setUser(null);
  };

  const storeName = getStoreName(locale);
  const [location, navigate] = useLocation();

  // Automatically close cart, mobile nav, and search on any route navigation
  useEffect(() => {
    setCartOpen(false);
    setMobileOpen(false);
    setSearchOpen(false);
  }, [location]);

  return (
    <>
      <AnnouncementBar />
      <div ref={sentinelRef} aria-hidden="true" className="h-px -mb-px w-full" />

      <header
        data-scrolled={scrolled ? "true" : undefined}
        className={cn(
          "sticky top-0 z-40 isolate w-full max-w-full border-b border-border overflow-x-clip",
          "transition-shadow duration-200 ease-d",
          "data-[scrolled=true]:shadow-[0_6px_24px_-12px_hsl(var(--foreground)/0.18)]",
        )}
      >
        {/* The blur sits on its own layer: on the header itself it would trap the fixed
            click-catcher of the account menu inside the header box. */}
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-0 -z-10 bg-background transition-colors duration-200 ease-d",
            scrolled && "bg-background/85 backdrop-blur-md backdrop-saturate-150",
          )}
        />
        <div className={cn(D_CONTAINER, "flex h-14 items-center gap-1 sm:gap-2 md:h-[68px] md:gap-4 lg:gap-6")}>
          <button
            type="button"
            className={cn(dButtonVariants({ variant: "ghost", size: "iconBare" }), "-ml-2 lg:hidden")}
            onClick={openMenu}
            aria-label={t("Aria.openMenu")}
            aria-expanded={mobileOpen}
          >
            <Menu size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>

          <HeaderBrand locale={locale} storeName={storeName} logoUrl={settings.logo_url} className="mr-auto lg:mr-0" />

          <HeaderNav links={links} locale={locale} />

          <div className="hidden min-w-0 flex-1 md:block lg:w-72 lg:flex-none lg:transition-[width] lg:duration-300 lg:ease-d lg:focus-within:w-[22rem]">
            <SearchBar locale={locale} onClose={() => {}} inline />
          </div>

          <div className="-mr-2 flex shrink-0 items-center gap-0.5">
            <LocaleSwitcher currentLocale={locale} className="mr-1 hidden lg:block" />

            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              className={cn(dButtonVariants({ variant: "ghost", size: "iconBare" }), "md:hidden", searchOpen && "bg-muted")}
              aria-label={t("Aria.search")}
              aria-expanded={searchOpen}
            >
              <Search size={22} strokeWidth={1.6} aria-hidden="true" />
            </button>

            {user && (
              <Link href={`/${locale}/wishlist`} className={cn(dButtonVariants({ variant: "ghost", size: "iconBare" }), "inline-flex")} aria-label={t("Aria.wishlist")}>
                <Heart size={22} strokeWidth={1.6} aria-hidden="true" />
              </Link>
            )}

            <AccountMenu locale={locale} user={user} onSignIn={openLogin} onSignOut={handleSignOut} />
            <CartIconButton onClick={openCart} />
          </div>
        </div>

        {/* Phone search row */}
        {searchOpen && (
          <div className={cn(D_CONTAINER, "d-fade pb-3 md:hidden")}>
            <SearchBar locale={locale} onClose={() => setSearchOpen(false)} autoFocus />
          </div>
        )}
      </header>

      {menuMounted && (
        <Suspense fallback={null}>
          <HeaderMenuDrawer
            open={mobileOpen}
            onOpenChange={setMobileOpen}
            locale={locale}
            storeName={storeName}
            logoUrl={settings.logo_url}
            links={links}
            user={user}
            onSignIn={openLogin}
            onSignOut={handleSignOut}
          />
        </Suspense>
      )}

      {/* Mobile bottom navigation */}
      <MobileBottomNav
        locale={locale}
        onCartClick={openCart}
        onAccountClick={() => {
          if (user) {
            // Navigate to profile on mobile (dropdown is desktop-only)
            navigate(`/${locale}/profile`);
          } else {
            openLogin();
          }
        }}
      />

      {cartMounted && (
        <Suspense fallback={null}>
          <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} locale={locale} />
        </Suspense>
      )}
      {loginMounted && (
        <Suspense fallback={null}>
          <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
