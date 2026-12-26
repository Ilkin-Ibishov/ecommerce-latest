import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { getSafeProxyUrl } from "@/lib/image-proxy";
import { getTranslatedField } from "@/lib/utils";
import type { MenuCategory } from "@/lib/queries/public-categories";
import { HomeSectionHeader } from "./HomeSectionHeader";

/**
 * Category tiles (Home board): square 12 px tiles that zoom their picture a little on hover,
 * the name and the product count under them. A swipe row on phones, a grid from md up.
 */
export function HomeCategories({ locale, categories }: { locale: string; categories: MenuCategory[] }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="home-categories">
      <HomeSectionHeader
        id="home-categories"
        title={t("HomePage.sections.categories")}
        link={{ href: `/${locale}/categories`, label: t("HomePage.sections.viewAll") }}
      />
      <ul
        className={
          "d-stagger -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] " +
          "md:mx-0 md:grid md:grid-cols-4 md:gap-4 md:overflow-visible md:px-0 lg:grid-cols-6"
        }
      >
        {categories.map((cat) => {
          const title = getTranslatedField(cat.category_translations, locale, "title", "Category");
          return (
            <li key={cat.id} className="d-rise w-[38%] shrink-0 snap-start min-[480px]:w-[28%] md:w-auto">
              <Link
                href={`/${locale}/categories/${cat.slug}`}
                className="group flex flex-col gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4"
              >
                <span className="block aspect-square overflow-hidden rounded-xl bg-muted">
                  {cat.icon_url ? (
                    <img
                      src={getSafeProxyUrl(cat.icon_url, "thumbnail")}
                      alt=""
                      loading="lazy"
                      onError={(e) => {
                        if (cat.icon_url && e.currentTarget.src !== cat.icon_url) {
                          e.currentTarget.src = cat.icon_url;
                        }
                      }}
                      className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-[400ms] motion-safe:ease-d motion-safe:group-hover:scale-[1.03]"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="grid h-full w-full place-items-center text-4xl font-semibold tracking-[-0.04em] text-foreground/25 motion-safe:transition-transform motion-safe:duration-[400ms] motion-safe:ease-d motion-safe:group-hover:scale-[1.03]"
                    >
                      {title.charAt(0).toUpperCase()}
                    </span>
                  )}
                </span>
                <span className="flex items-baseline justify-between gap-2 px-0.5">
                  <span className="truncate text-[15px] font-medium text-foreground">{title}</span>
                  {cat.product_count > 0 && (
                    <span className="shrink-0 text-[13px] text-muted-foreground tabular">{cat.product_count}</span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
