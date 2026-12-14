import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import { getTranslatedField } from "@/lib/utils";
import type { MenuCategory } from "@/lib/queries/public-categories";
import { Skeleton } from "@/components/ui/skeleton";

/** Category rows of the menu drawer: a small tile (icon or initial), the name, a chevron. 48 px tall. */
export function MenuCategoryList({
  locale,
  categories,
  loading,
  onNavigate,
}: {
  locale: string;
  categories: MenuCategory[];
  loading: boolean;
  onNavigate: () => void;
}) {
  if (loading) {
    return (
      <div className="flex flex-col gap-2 py-1" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex min-h-12 items-center gap-3">
            <Skeleton className="h-9 w-9 shrink-0" />
            <Skeleton className="h-3.5 w-2/5" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <ul className="flex flex-col">
      {categories.map((cat, i) => {
        const title = getTranslatedField(cat.category_translations, locale, "title", cat.slug);
        return (
          <li key={cat.id} className="d-rise" style={{ "--i": i } as React.CSSProperties}>
            <Link
              href={`/${locale}/categories/${cat.slug}`}
              onClick={onNavigate}
              className="group flex min-h-12 items-center gap-3 rounded-[10px] px-1 text-base text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-muted text-sm font-semibold text-muted-foreground">
                {cat.icon_url ? (
                  <img src={cat.icon_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  title.charAt(0).toUpperCase()
                )}
              </span>
              <span className="min-w-0 flex-1 truncate">{title}</span>
              <ChevronRight
                size={16}
                aria-hidden="true"
                className="text-muted-foreground transition-transform duration-200 ease-d group-hover:translate-x-0.5"
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
