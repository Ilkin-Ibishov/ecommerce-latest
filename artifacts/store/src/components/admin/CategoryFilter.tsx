import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { getTranslatedField } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

interface CategoryFilterProps {
  value: string | null;
  onFilter: (categoryId: string | null) => void;
  /** Optional preloaded categories to avoid a duplicate Supabase read when the parent already fetched them. */
  categories?: { id: string; title: string }[];
}

export function CategoryFilter({ value, onFilter, categories: preloaded }: CategoryFilterProps) {
  const { t, locale } = useI18n();
  const [fetched, setFetched] = useState<{ id: string; title: string }[]>([]);

  useEffect(() => {
    if (preloaded) return;
    const supabase = createClient();
    supabase
      .from("categories")
      .select("id, category_translations(lang_code, title)")
      .order("slug")
      .then(({ data }) => {
        setFetched(
          (data ?? [])
            .map((c) => ({
              id: c.id,
              title: getTranslatedField(c.category_translations, locale, "title", c.id),
            }))
            .sort((a, b) => a.title.localeCompare(b.title)),
        );
      });
  }, [locale, preloaded]);

  const categories = preloaded ?? fetched;

  return (
    <select
      value={value ?? ""}
      onChange={(e) => onFilter(e.target.value || null)}
      className="px-3 py-1.5 rounded-lg border border-border bg-background text-sm focus:outline-none w-full sm:w-auto"
    >
      <option value="">{t("Admin.Common.allCategories")}</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.title}
        </option>
      ))}
    </select>
  );
}
