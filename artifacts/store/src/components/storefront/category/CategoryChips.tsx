import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";

interface ChipCategory {
  id: string;
  slug: string;
  product_count: number;
  category_translations: Array<{ lang_code: string; title?: string | null }>;
}

/**
 * S12d: "Hamısı" + each subcategory with its count, at the top of a main category's page (design note
 * categories-and-delivery-methods.md §2 rules 4 and 6). Subcategories come in the API's position order; one without
 * visible products is left out. `buildHref(null)` is the whole category.
 */
export function CategoryChips({ locale, total, subcategories, activeSub, buildHref }: {
  locale: string;
  total: number;
  subcategories: ChipCategory[];
  activeSub: string | null;
  buildHref: (sub: string | null) => string;
}) {
  const { t } = useI18n();
  const shown = subcategories.filter((s) => s.product_count > 0);
  if (shown.length === 0) return null;
  const chip = (key: string, label: string, count: number, sub: string | null) => {
    const active = activeSub === sub;
    return (
      <Link key={key} href={buildHref(sub)} aria-current={active ? "page" : undefined}
        className={`text-sm px-3 py-1.5 rounded-full border transition whitespace-nowrap ${active ? "bg-primary text-primary-foreground border-primary" : "bg-background border-border hover:border-primary hover:text-brand"}`}>
        {label} <span className={active ? "opacity-80" : "text-muted-foreground"}>({count})</span>
      </Link>
    );
  };
  return (
    <nav aria-label={t("CategoryPage.subcategoriesLabel")} className="flex flex-wrap gap-2 mb-6">
      {chip("all", t("CategoryPage.allChip"), total, null)}
      {shown.map((s) => chip(s.id, getTranslatedField(s.category_translations, locale, "title", s.slug), s.product_count, s.slug))}
    </nav>
  );
}
