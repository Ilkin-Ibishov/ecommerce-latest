import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

/**
 * Search box at the top of the search page (MShopSearch board): ink outline on focus, a clear cross
 * and Enter to search. It only changes the address; the page reads the term from there.
 */
export function SearchField({ locale, initial, autoFocus, className }: {
  locale: string;
  initial: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const [value, setValue] = useState(initial);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setValue(initial); }, [initial]);

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const q = value.trim();
        if (q) setLocation(`/${locale}/search?q=${encodeURIComponent(q)}`);
      }}
      className={cn("flex gap-2", className)}
    >
      <label className="group flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-[10px] border border-input bg-background px-3.5 transition-colors duration-[120ms] focus-within:border-foreground focus-within:ring-1 focus-within:ring-foreground">
        <Search size={18} aria-hidden className="shrink-0 text-muted-foreground group-focus-within:text-foreground" />
        <span className="sr-only">{t("StoreBrowse.search.label")}</span>
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t("StoreBrowse.search.placeholder")}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden"
        />
        {value && (
          <button
            type="button"
            onClick={() => { setValue(""); inputRef.current?.focus(); }}
            aria-label={t("StoreBrowse.search.clearInput")}
            className="d-press -mr-1.5 flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={16} />
          </button>
        )}
      </label>
      <button
        type="submit"
        className="d-press hidden h-12 shrink-0 items-center rounded-[10px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:inline-flex"
      >
        {t("StoreBrowse.search.submit")}
      </button>
    </form>
  );
}
