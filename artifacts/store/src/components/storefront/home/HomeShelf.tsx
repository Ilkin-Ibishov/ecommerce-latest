import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";
import ProductCard from "@/components/storefront/ProductCard";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { HomeSectionHeader } from "./HomeSectionHeader";

type ShelfKey = "featured" | "sale";

interface ShelfProduct {
  id: string;
  slug: string;
  price: number;
  original_price?: number | null;
  product_translations?: Array<Record<string, unknown>> | null;
  product_images?: Array<{ url: string }> | null;
  is_on_sale?: boolean;
  is_deal_of_day?: boolean;
  stock?: number | null;
  availableStock?: number | null;
  available_quantity?: number | null;
  brand?: string | null;
  variantCount?: number | null;
  fromPrice?: number | null;
}

/**
 * The product shelf of the home page: featured and on-sale products behind one sliding
 * segmented tab (Home board "new arrivals"). With only one list there is no tab. Cards come in
 * one by one (40 ms stagger) each time the tab changes.
 */
export function HomeShelf({
  locale,
  featured,
  onSale,
}: {
  locale: string;
  featured: ShelfProduct[];
  onSale: ShelfProduct[];
}) {
  const { t } = useI18n();
  const shelves = [
    { value: "featured" as const, label: t("StoreChrome.home.tabFeatured"), title: t("HomePage.sections.featured"), items: featured, href: `/${locale}/products` },
    { value: "sale" as const, label: t("StoreChrome.home.tabSale"), title: t("HomePage.sections.onSale"), items: onSale, href: `/${locale}/products?sale=true` },
  ].filter((s) => s.items.length > 0);
  const [tab, setTab] = useState<ShelfKey>(shelves[0]?.value ?? "featured");
  const current = shelves.find((s) => s.value === tab) ?? shelves[0];
  if (!current) return null;
  const tabs = shelves.length > 1;

  return (
    <section aria-labelledby="home-shelf">
      <HomeSectionHeader
        id="home-shelf"
        title={tabs ? t("StoreChrome.home.shelfTitle") : current.title}
        link={{ href: current.href, label: t("HomePage.sections.viewAll") }}
      >
        {tabs && (
          <SegmentedControl
            aria-label={t("StoreChrome.home.shelfTitle")}
            options={shelves.map((s) => ({ value: s.value, label: s.label }))}
            value={current.value}
            onValueChange={setTab}
            className="w-full min-w-0 sm:w-auto sm:min-w-[17rem]"
          />
        )}
      </HomeSectionHeader>
      <div key={current.value} className="d-stagger grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 md:gap-x-5 md:gap-y-9 lg:grid-cols-4">
        {current.items.map((product) => (
          <ProductCard
            key={product.id}
            productId={product.id}
            slug={product.slug}
            title={getTranslatedField(product.product_translations, locale, "title", "Product")}
            price={product.price}
            originalPrice={product.original_price}
            image={product.product_images?.[0]?.url ?? null}
            isOnSale={current.value === "sale" || product.is_on_sale}
            isDealOfDay={product.is_deal_of_day}
            stock={product.stock}
            availableStock={product.availableStock}
            available_quantity={product.available_quantity}
            brand={product.brand}
            variantCount={product.variantCount}
            fromPrice={product.fromPrice}
            locale={locale}
          />
        ))}
      </div>
    </section>
  );
}
