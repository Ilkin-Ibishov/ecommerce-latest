import { usePageTitle } from "@/lib/usePageTitle";
import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "wouter";
import { fetchPublicCategories, buildMenu, type MenuCategory } from "@/lib/queries/public-categories";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { EmptyState } from "@/components/ui/empty-state";
import { chipClass } from "@/components/storefront/browse/FilterChip";

import { D_CONTAINER } from "@/lib/design/d-classes";
import { fill } from "@/lib/i18n/fill";
import { Skeleton } from "@/components/ui/skeleton";
const SUBS_SHOWN = 5;

export default function CategoriesPage({ locale }: { locale: string }) {
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const { t } = useI18n();
  usePageTitle(locale, t("Categories.title"));
  const showSkeleton = useDelayedFlag(loading);

  useEffect(() => {
    let live = true;
    fetchPublicCategories()
      .then((rows) => { if (live) setCategories(buildMenu(rows)); })
      .catch((e: unknown) => { console.error("[CategoriesPage]", e); if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  const getTitle = (translations: any[] | null) =>
    translations?.find((t: any) => t.lang_code === locale)?.title ?? translations?.[0]?.title ?? "Untitled";

  return (
    <div className={cn(D_CONTAINER, "pt-6 pb-20 md:pt-8 lg:pt-10")}>
      <header className="mb-8 flex flex-col gap-2 md:mb-10">
        <h1 className="d-rise text-[28px] font-semibold leading-[1.1] tracking-[-0.03em] md:text-[36px] lg:text-[44px]">{t("Categories.title")}</h1>
        <p className="text-[15px] text-muted-foreground md:text-base">{t("StoreBrowse.categories.subtitle")}</p>
      </header>

      {loading ? (
        showSkeleton ? (
          <div aria-hidden className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex flex-col gap-3">
                <Skeleton className="aspect-[4/3] rounded-2xl" />
                <Skeleton className="h-5 w-1/2 rounded-md" />
              </div>
            ))}
          </div>
        ) : <div className="min-h-[40vh]" />
      ) : categories.length === 0 ? (
        <div role={failed ? "alert" : undefined}>
          <EmptyState variant="muted" title={t(failed ? "Categories.loadError" : "Categories.empty")} />
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-x-5 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((cat, i) => {
            const title = getTitle(cat.category_translations);
            const subs = cat.subcategories ?? [];
            const href = `/${locale}/categories/${cat.slug}`;
            return (
              <li key={cat.id} className="d-rise flex min-w-0 flex-col gap-3" style={{ "--i": Math.min(i, 11) } as CSSProperties}>
                <Link href={href} className="group flex flex-col gap-3 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
                    {cat.icon_url ? (
                      <img
                        src={cat.icon_url}
                        alt=""
                        loading={i < 3 ? "eager" : "lazy"}
                        className="h-full w-full object-cover transition-transform duration-[400ms] ease-(--ease-d) group-hover:scale-[1.03] motion-reduce:transition-none"
                      />
                    ) : (
                      <span aria-hidden className="flex h-full w-full items-center justify-center text-[64px] font-semibold text-subtle transition-transform duration-[400ms] ease-(--ease-d) group-hover:scale-[1.03] motion-reduce:transition-none">
                        {title.charAt(0).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="truncate text-lg font-semibold tracking-[-0.01em] md:text-xl">
                      <span className="d-link">{title}</span>
                    </h2>
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                      {fill(t("StoreBrowse.listing.count"), { count: cat.product_count })}
                    </span>
                  </div>
                </Link>

                {subs.length > 0 && (
                  <nav aria-label={`${t("CategoryPage.subcategoriesLabel")}: ${title}`} className="flex flex-wrap gap-2">
                    {subs.slice(0, SUBS_SHOWN).map((sub) => (
                      <Link key={sub.id} href={`/${locale}/categories/${sub.slug}`} className={chipClass(false, "h-10 px-3.5 md:h-9")}>
                        {getTitle(sub.category_translations)}
                      </Link>
                    ))}
                    {subs.length > SUBS_SHOWN && (
                      <Link href={href} className={chipClass(false, "h-10 px-3.5 text-muted-foreground md:h-9")}>
                        {fill(t("StoreBrowse.categories.more"), { count: subs.length - SUBS_SHOWN })}
                      </Link>
                    )}
                  </nav>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
