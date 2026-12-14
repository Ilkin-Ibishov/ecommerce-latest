import { apiFetch } from "@/lib/api-client";
import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { Search } from "lucide-react";
import SearchSuggestions from "./SearchSuggestions";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

export function SearchBar({ locale, onClose, inline, autoFocus, dark }: {
  locale: string;
  onClose: () => void;
  inline?: boolean;
  autoFocus?: boolean;
  dark?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<{ products: any[]; categories: any[] }>({ products: [], categories: [] });
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);

  const fetchSuggestions = (q: string) => {
    if (q.length < 2) {
      closeSuggestions();
      return;
    }
    const requestId = ++requestRef.current;
    setLoading(true);
    apiFetch(`/search/suggest?q=${encodeURIComponent(q)}&locale=${locale}`)
      .then((r) => r.json())
      .then((data) => {
        if (requestId !== requestRef.current) return;
        setSuggestions({ products: data.products ?? [], categories: data.categories ?? [] });
        setShowSuggestions(true);
        setActiveIndex(-1);
      })
      .catch(() => {
        if (requestId !== requestRef.current) return;
        setSuggestions({ products: [], categories: [] });
      })
      .finally(() => {
        if (requestId !== requestRef.current) return;
        setLoading(false);
      });
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setQuery(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchSuggestions(val.trim()), 250);
  };

  const totalItems = suggestions.products.length + suggestions.categories.length;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showSuggestions) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i < totalItems - 1 ? i + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i > 0 ? i - 1 : totalItems - 1));
    } else if (e.key === "Enter" && activeIndex >= 0) {
      e.preventDefault();
      // Navigate to the active suggestion
      if (activeIndex < suggestions.products.length) {
        const p = suggestions.products[activeIndex];
        setLocation(`/${locale}/products/${p.slug}`);
      } else {
        const cat = suggestions.categories[activeIndex - suggestions.products.length];
        setLocation(`/${locale}/categories/${cat.slug}`);
      }
      closeSuggestions();
      onClose();
    } else if (e.key === "Escape") {
      closeSuggestions();
    }
  };

  // Invalidates any in-flight request (its handlers drop themselves) and resets the dropdown,
  // so a late response can never re-open stale suggestions.
  const closeSuggestions = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    requestRef.current++;
    setLoading(false);
    setSuggestions({ products: [], categories: [] });
    setShowSuggestions(false);
    setActiveIndex(-1);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      setLocation(`/${locale}/search?q=${encodeURIComponent(query.trim())}`);
      closeSuggestions();
      onClose();
    }
  };

  useEffect(() => {
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, []);

  const suggestionsList = (
    <SearchSuggestions
      products={suggestions.products}
      categories={suggestions.categories}
      query={query}
      locale={locale}
      visible={showSuggestions}
      activeIndex={activeIndex}
      onClose={closeSuggestions}
      onSelect={closeSuggestions}
    />
  );

  // Design D: one pill field on the muted surface; the line turns accent on focus. Enter submits,
  // so the submit button is kept for screen readers and keyboard users but not drawn.
  const field = (
    <div className="relative min-w-0 flex-1">
      <Search
        size={18}
        strokeWidth={1.75}
        aria-hidden="true"
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
      <input
        autoFocus={autoFocus}
        type="search"
        value={query}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onFocus={() => { if (query.trim().length >= 2) fetchSuggestions(query.trim()); }}
        placeholder={t("Header.searchPlaceholder")}
        aria-label={t("Aria.search")}
        className={cn(
          "h-11 w-full rounded-full border border-transparent bg-muted pl-10 pr-4 text-[15px] text-foreground",
          "placeholder:text-muted-foreground transition-[border-color,background-color,box-shadow] duration-200 ease-d",
          "hover:border-input focus:border-primary focus:bg-background focus:outline-none focus:ring-1 focus:ring-primary",
          "max-md:text-base [&::-webkit-search-cancel-button]:appearance-none",
          loading && "pr-10",
        )}
        autoComplete="off"
      />
      {loading && (
        <span
          aria-hidden="true"
          className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-muted-foreground motion-reduce:animate-none"
        />
      )}
    </div>
  );

  if (inline) {
    return (
      <div ref={containerRef} className="relative w-full">
        <form role="search" onSubmit={handleSubmit} className="flex w-full">
          {field}
          <button type="submit" className="sr-only">{t("Header.search")}</button>
        </form>
        {suggestionsList}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <form role="search" onSubmit={handleSubmit} className="flex items-center gap-1">
        {field}
        <button type="submit" className="sr-only">{t("Header.search")}</button>
        <button
          type="button"
          onClick={onClose}
          className="h-11 shrink-0 rounded-[10px] px-3 text-[15px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("Header.cancel")}
        </button>
      </form>
      {suggestionsList}
    </div>
  );
}
