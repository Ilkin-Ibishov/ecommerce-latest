import { usePageTitle } from "@/lib/usePageTitle";
import { useDocumentHead } from "@/lib/useDocumentHead";
import { useSettings } from "@/lib/settings/context";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n/context";
import { cn, getTranslatedField } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { HomeBelowHeroSkeleton } from "@/components/storefront/HomeSkeleton";
import Reveal from "@/components/ui/Reveal";
import TrustBadges from "@/components/storefront/TrustBadges";
import HeroCarousel, { type HeroSpotlight } from "@/components/storefront/HeroCarousel";
import { HomeCategories } from "@/components/storefront/home/HomeCategories";
import { HomeShelf } from "@/components/storefront/home/HomeShelf";
import { DealOfDayCard } from "@/components/storefront/home/DealOfDayCard";
import { BrandStrip } from "@/components/storefront/home/BrandStrip";
import { useHomeData, useBrandBanner, useHomeBanners } from "@/components/storefront/home/useHomeData";

import { D_CONTAINER } from "@/lib/design/d-classes";
function SetupBanner() {
  return (
    <div className="rounded-2xl border-2 border-dashed border-primary/30 bg-primary/5 p-10 text-center">
      <h2 className="text-2xl font-semibold tracking-[-0.03em] mb-2">Store is ready — connect your database</h2>
      <p className="text-muted-foreground mb-4 max-w-lg mx-auto">
        Set <code className="bg-muted px-1 rounded">VITE_SUPABASE_URL</code> and{" "}
        <code className="bg-muted px-1 rounded">VITE_SUPABASE_ANON_KEY</code> in your environment variables to connect to your Supabase project.
      </p>
    </div>
  );
}

/**
 * Home (Home board, design D): hero → category tiles → product shelf with a sliding tab →
 * deal of the day → brands → perks. Sections rise into view once when scrolled to; the skeleton
 * shows only when loading takes longer than 300 ms.
 */
export default function HomePage({ locale }: { locale: string }) {
  const { t } = useI18n();
  const { getStoreName, getFooterText } = useSettings();
  usePageTitle(locale, null);
  const storeName = typeof getStoreName === "function" ? getStoreName(locale).trim() : "";
  const footerText = typeof getFooterText === "function" ? getFooterText(locale).trim() : "";
  const subtitle = footerText || t("HomePage.hero.subtitle");
  useDocumentHead({ description: storeName ? `${storeName} — ${subtitle}` : subtitle });
  const configured = isSupabaseConfigured();
  const { featured, onSale, dealOfDay, categories, loading } = useHomeData(configured);
  const { brands, bannerEnabled, brandsLoaded } = useBrandBanner();
  const banners = useHomeBanners();
  const showSkeleton = useDelayedFlag(loading);

  const lead = featured.find((p) => p.product_images?.[0]?.url) ?? null;
  const spotlight: HeroSpotlight | null = lead
    ? {
        title: getTranslatedField(lead.product_translations, locale, "title", "Product"),
        price: lead.price,
        image: lead.product_images[0].url,
        href: `/${locale}/products/${lead.slug}`,
      }
    : null;

  return (
    <div className={cn(D_CONTAINER, "flex flex-col gap-12 pb-4 md:gap-16 lg:gap-[72px]")}>
      <HeroCarousel locale={locale} spotlight={spotlight} banners={banners} />

      {loading ? (
        showSkeleton ? (
          <HomeBelowHeroSkeleton />
        ) : (
          <div className="min-h-[100dvh]" aria-busy="true" />
        )
      ) : (
        <>
          {!configured && import.meta.env.DEV && <SetupBanner />}

          {categories.length > 0 && (
            <Reveal><HomeCategories locale={locale} categories={categories} /></Reveal>
          )}

          {(featured.length > 0 || onSale.length > 0) && (
            <Reveal><HomeShelf locale={locale} featured={featured} onSale={onSale} /></Reveal>
          )}

          {configured && featured.length === 0 && onSale.length === 0 && (
            <div className="py-16 text-center md:py-24">
              <h2 className="mb-2 text-2xl font-semibold tracking-[-0.03em]">{t("HomePage.empty.title")}</h2>
              <p className="text-muted-foreground">{t("HomePage.empty.subtitle")}</p>
            </div>
          )}

          {dealOfDay && (
            <Reveal><DealOfDayCard deal={dealOfDay} locale={locale} /></Reveal>
          )}

          {/* Brand logos strip — auto-scrolling marquee */}
          {bannerEnabled && (!brandsLoaded || brands.length > 0) && (
            <BrandStrip brands={brands} locale={locale} />
          )}

          <Reveal><TrustBadges /></Reveal>
        </>
      )}
    </div>
  );
}
