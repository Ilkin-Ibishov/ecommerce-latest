import { useId, useMemo, useState } from "react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Input, NativeSelect } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import { hasLocalePrefix, isSafeBannerUrl } from "@workspace/common";
import {
  extractProductSlug,
  isProductDestination,
  resolveProductTitle,
  type BannerProductOption,
} from "./banner-helpers";

export type DestinationMode = "product" | "custom";

interface BannerDestinationFieldProps {
  mode: DestinationMode;
  onModeChange: (mode: DestinationMode) => void;
  ctaUrl: string;
  onCtaUrlChange: (url: string) => void;
  products: BannerProductOption[];
  productsLoading: boolean;
  productsError: string;
}

/**
 * Lets shop owners point a banner button straight at a product instead of typing raw URLs,
 * while still supporting custom paths/URLs when needed.
 */
export function BannerDestinationField({
  mode,
  onModeChange,
  ctaUrl,
  onCtaUrlChange,
  products,
  productsLoading,
  productsError,
}: BannerDestinationFieldProps) {
  const { t, locale } = useI18n();
  const [search, setSearch] = useState("");
  const searchId = useId();
  const selectId = useId();
  const customInputId = useId();

  const currentSlug = extractProductSlug(ctaUrl) ?? "";
  const matchedProduct = useMemo(
    () => products.find((p) => p.slug === currentSlug) ?? null,
    [products, currentSlug],
  );

  const mappedProducts = useMemo(
    () =>
      products.map((product) => ({
        product,
        title: resolveProductTitle(product, locale),
      })),
    [products, locale],
  );

  const { filteredProducts, hasSearchMatch } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = q
      ? mappedProducts.filter(
          ({ product, title }) =>
            title.toLowerCase().includes(q) || product.slug.toLowerCase().includes(q),
        )
      : mappedProducts;
    const hasMatch = matched.length > 0;
    const list = [...matched];
    if (matchedProduct && !list.some((item) => item.product.slug === matchedProduct.slug)) {
      list.unshift({
        product: matchedProduct,
        title: resolveProductTitle(matchedProduct, locale),
      });
    }
    return { filteredProducts: list, hasSearchMatch: hasMatch };
  }, [mappedProducts, search, matchedProduct, locale]);

  const handleModeChange = (nextMode: DestinationMode) => {
    if (nextMode === "product" && !isProductDestination(ctaUrl)) {
      onCtaUrlChange("");
    }
    onModeChange(nextMode);
  };

  const showPreview =
    ctaUrl.trim().startsWith("/") &&
    isSafeBannerUrl(ctaUrl) &&
    !hasLocalePrefix(ctaUrl);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t("Admin.Banners.destinationLabel")}</span>
        <SegmentedControl
          aria-label={t("Admin.Banners.destinationLabel")}
          value={mode}
          onValueChange={handleModeChange}
          options={[
            { value: "product", label: t("Admin.Banners.destinationProduct") },
            { value: "custom", label: t("Admin.Banners.destinationCustom") },
          ]}
        />
      </div>

      {mode === "product" ? (
        <div className="space-y-2">
          {productsError && (
            <p role="alert" className="text-xs text-destructive-text">
              {productsError}
            </p>
          )}
          {products.length > 8 && (
            <div>
              <label htmlFor={searchId} className="sr-only">
                {t("Admin.Banners.searchProducts")}
              </label>
              <Input
                id={searchId}
                size="sm"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("Admin.Banners.searchProducts")}
              />
            </div>
          )}
          <div>
            <label htmlFor={selectId} className="sr-only">
              {t("Admin.Banners.selectProduct")}
            </label>
            <NativeSelect
              id={selectId}
              name="cta_product"
              value={currentSlug}
              disabled={productsLoading}
              onChange={(e) => {
                const slug = e.target.value;
                onCtaUrlChange(slug ? `/products/${slug}` : "");
              }}
            >
              <option value="">
                {productsLoading ? t("Admin.Common.loading") : t("Admin.Banners.noDestination")}
              </option>
              {currentSlug && !matchedProduct && (
                <option value={currentSlug}>
                  {t("Admin.Banners.productUnavailable").replace("{slug}", currentSlug)}
                </option>
              )}
              {filteredProducts.map(({ product, title }) => (
                <option key={product.id} value={product.slug}>
                  {title}
                </option>
              ))}
            </NativeSelect>
          </div>
          {search.trim() && !hasSearchMatch && (
            <p className="text-xs text-muted-foreground">{t("Admin.Banners.noProductsMatch")}</p>
          )}
        </div>
      ) : (
        <div>
          <label htmlFor={customInputId} className="sr-only">
            {t("Admin.Banners.labelCtaUrl")}
          </label>
          <Input
            id={customInputId}
            name="cta_url"
            type="text"
            value={ctaUrl}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => onCtaUrlChange(e.target.value)}
            placeholder={t("Admin.Banners.placeholderCtaUrl")}
          />
        </div>
      )}

      {showPreview && (
        <p className="text-xs text-muted-foreground break-all">
          → /{locale}
          {ctaUrl.trim() === "/" ? "" : ctaUrl.trim()}
        </p>
      )}
    </div>
  );
}
