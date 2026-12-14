import type { ReactNode } from "react";
import { Link } from "wouter";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

import { dButtonVariants } from "@/components/ui/button";
type UrlPatch = Record<string, string | null>;

export interface ProductsFiltersProps {
  locale: string;
  buildUrl: (patch: UrlPatch) => string;
  sale: boolean;
  deal: boolean;
  inStock: boolean;
  brands: string[];
  brand: string;
  categories: Array<{ id: string; slug: string; title: string }>;
  priceMin: string;
  priceMax: string;
  onPriceMin: (v: string) => void;
  onPriceMax: (v: string) => void;
  onApplyPrice: () => void;
  onClearPrice: () => void;
  hasPrice: boolean;
  /** Called after a filter link is followed (the phone sheet stays open; the desktop column ignores it). */
  onPick?: () => void;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1 border-t border-border py-4 first:border-t-0 first:pt-0 lg:first:border-t lg:first:pt-4">
      <h3 className="pb-1.5 text-[15px] font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** One option row: a link with a check box (or a round mark for one-of-many choices) and its label. */
function Option({ href, on, label, round, onPick }: { href: string; on: boolean; label: string; round?: boolean; onPick?: () => void }) {
  return (
    <Link
      href={href}
      onClick={onPick}
      aria-current={on ? "true" : undefined}
      className="group flex min-h-11 items-center gap-3 rounded-md text-[15px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9"
    >
      <span
        aria-hidden
        className={cn(
          "flex size-5 shrink-0 items-center justify-center border-[1.5px] transition-colors duration-[120ms]",
          round ? "rounded-full" : "rounded-[6px]",
          on ? "border-foreground bg-foreground text-background" : "border-subtle bg-background group-hover:border-foreground",
        )}
      >
        {on && (round ? <span className="size-2 rounded-full bg-background" /> : <Check size={13} strokeWidth={3} />)}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </Link>
  );
}

const field =
  "h-11 w-full min-w-0 rounded-[10px] border border-input bg-background px-3 text-[15px] tabular-nums placeholder:text-subtle focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring";

/** Filter groups of the all-products page: desktop left column and the phone bottom sheet share it. */
export function ProductsFilters(p: ProductsFiltersProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col">
      <Group title={t("StoreBrowse.listing.typeGroup")}>
        <Option round onPick={p.onPick} href={p.buildUrl({ sale: null, deal: null })} on={!p.sale && !p.deal} label={t("Products.allProductsFilter")} />
        <Option round onPick={p.onPick} href={p.buildUrl({ sale: "true", deal: null })} on={p.sale} label={t("Products.discounted")} />
        <Option round onPick={p.onPick} href={p.buildUrl({ deal: "true", sale: null })} on={p.deal} label={t("Products.dealOfDayFilter")} />
      </Group>

      <Group title={t("StoreBrowse.listing.stockGroup")}>
        <Option onPick={p.onPick} href={p.buildUrl({ instock: p.inStock ? null : "true" })} on={p.inStock} label={t("Products.inStockOnly")} />
      </Group>

      {p.brands.length > 0 && (
        <Group title={t("StoreBrowse.listing.brandGroup")}>
          <div className="flex max-h-60 flex-col gap-1 overflow-y-auto pr-1">
            {p.brands.map((b) => (
              <Option key={b} onPick={p.onPick} href={p.buildUrl({ brand: b === p.brand ? null : b })} on={p.brand === b} label={b} />
            ))}
          </div>
        </Group>
      )}

      <Group title={t("StoreBrowse.listing.priceGroup")}>
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(e) => { e.preventDefault(); p.onApplyPrice(); }}
        >
          <div className="flex items-center gap-2">
            <input type="number" inputMode="decimal" min={0} value={p.priceMin} onChange={(e) => p.onPriceMin(e.target.value)}
              placeholder={t("StoreBrowse.listing.priceMin")} aria-label={t("StoreBrowse.listing.priceMin")} className={field} />
            <span aria-hidden className="text-subtle">–</span>
            <input type="number" inputMode="decimal" min={0} value={p.priceMax} onChange={(e) => p.onPriceMax(e.target.value)}
              placeholder={t("StoreBrowse.listing.priceMax")} aria-label={t("StoreBrowse.listing.priceMax")} className={field} />
          </div>
          <button type="submit" className={cn(dButtonVariants({ variant: "outline", size: "touch" }), "h-11 w-full text-sm")}>{t("StoreBrowse.listing.priceApply")}</button>
          {p.hasPrice && (
            <button type="button" onClick={p.onClearPrice} className="d-link self-start text-sm text-muted-foreground hover:text-foreground">
              {t("Products.clearPriceFilter")}
            </button>
          )}
        </form>
      </Group>

      {p.categories.length > 0 && (
        <Group title={t("StoreBrowse.listing.categoryGroup")}>
          {p.categories.map((cat) => (
            <Link key={cat.id} href={`/${p.locale}/categories/${cat.slug}`}
              className="flex min-h-11 items-center rounded-md text-[15px] text-text-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9">
              <span className="d-link truncate">{cat.title}</span>
            </Link>
          ))}
        </Group>
      )}
    </div>
  );
}
