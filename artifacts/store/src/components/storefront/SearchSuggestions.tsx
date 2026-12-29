import { useEffect, useRef, useCallback } from "react";
import { Link } from "wouter";
import { Search } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { getProxyUrl } from "@/lib/image-proxy";
import { cn } from "@/lib/utils";

interface ProductSuggestion {
  id: string;
  slug: string;
  title: string;
  price: number;
  image: string | null;
}

interface CategorySuggestion {
  id: string;
  slug: string;
  title: string;
}

interface SearchSuggestionsProps {
  products: ProductSuggestion[];
  categories: CategorySuggestion[];
  query: string;
  locale: string;
  visible: boolean;
  activeIndex: number;
  onClose: () => void;
  onSelect: () => void;
}

export default function SearchSuggestions({
  products,
  categories,
  query,
  locale,
  visible,
  activeIndex,
  onClose,
  onSelect,
}: SearchSuggestionsProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);

  const handleClickOutside = useCallback(
    (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    },
    [onClose]
  );

  useEffect(() => {
    if (visible) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
    return undefined;
  }, [visible, handleClickOutside]);

  if (!visible || (products.length === 0 && categories.length === 0)) {
    // Show "no results" only if query is valid length
    if (!visible || query.length < 2) return null;
    return (
      <div
        ref={containerRef}
        className="absolute top-full left-0 right-0 z-50 mt-1.5 rounded-[14px] border border-border bg-background p-4 text-center shadow-[0_8px_24px_-6px_hsl(var(--foreground)/0.16)]"
      >
        <p className="text-sm text-muted-foreground">{t("SearchSuggestions.noResults")}</p>
        <Link
          href={`/${locale}/products`}
          onClick={onSelect}
          className="d-link mt-1.5 inline-block text-sm font-medium text-foreground"
        >
          {t("SearchSuggestions.browseAll")}
        </Link>
      </div>
    );
  }

  let itemIndex = -1;

  return (
    <div
      ref={containerRef}
      className="absolute top-full left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-[14px] border border-border bg-background shadow-[0_8px_24px_-6px_hsl(var(--foreground)/0.16)]"
    >
      {/* Product suggestions */}
      {products.length > 0 && (
        <ul className="p-2">
          {products.map((product) => {
            itemIndex++;
            const isActive = itemIndex === activeIndex;
            return (
              <li key={product.id}>
                <Link
                  href={`/${locale}/products/${product.slug}`}
                  onClick={onSelect}
                  className={cn(
                    "flex items-center gap-3 rounded-[10px] px-3 py-2 transition-colors duration-[var(--d-change,220ms)] ease-d",
                    isActive ? "bg-muted" : "hover:bg-muted",
                  )}
                >
                  <div className="h-12 w-10 shrink-0 overflow-hidden rounded-md bg-muted">
                    {product.image ? (
                      <img
                        src={getProxyUrl(product.image, "thumbnail")}
                        alt={product.title}
                        className="h-full w-full object-cover"
                        onError={(e) => {
                          if (product.image && e.currentTarget.src !== product.image) {
                            e.currentTarget.src = product.image;
                          }
                        }}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
                        <Search size={14} aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-foreground">
                    {product.title}
                  </span>
                  <span className="tabular shrink-0 text-[15px] font-semibold text-foreground">
                    {formatAzn(product.price)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {/* Category suggestions */}
      {categories.length > 0 && (
        <div className="border-t border-border px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-muted-foreground">
              {t("SearchSuggestions.categories")}
            </span>
            {categories.map((cat) => {
              itemIndex++;
              const isActive = itemIndex === activeIndex;
              return (
                <Link
                  key={cat.id}
                  href={`/${locale}/categories/${cat.slug}`}
                  onClick={onSelect}
                  className={cn(
                    "d-press inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold transition-colors",
                    isActive
                      ? "bg-foreground text-background"
                      : "bg-secondary text-foreground hover:bg-muted",
                  )}
                >
                  <span className="truncate">{cat.title}</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* "View all" link */}
      <div className="border-t border-border px-4 py-2.5">
        <Link
          href={`/${locale}/search?q=${encodeURIComponent(query)}`}
          onClick={onSelect}
          className="d-link inline-block text-sm font-medium text-foreground"
        >
          {t("SearchSuggestions.viewAll")} &ldquo;{query}&rdquo;
        </Link>
      </div>
    </div>
  );
}
