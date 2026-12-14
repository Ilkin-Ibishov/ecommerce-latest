import { useState, useEffect, useRef } from "react";
import { Search, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

interface SearchInputProps {
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  debounceMs?: number;
}

export function SearchInput({ placeholder, value, onChange, debounceMs = 300 }: SearchInputProps) {
  const { t } = useI18n();
  const [internal, setInternal] = useState(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Sync external value changes
  useEffect(() => {
    setInternal(value);
  }, [value]);

  // Debounce internal changes to parent when debounceMs > 0
  useEffect(() => {
    if (debounceMs <= 0) return;
    if (internal === value) return; // Skip if already synced
    const timer = setTimeout(() => onChangeRef.current(internal), debounceMs);
    return () => clearTimeout(timer);
  }, [internal, value, debounceMs]);

  const handleInputChange = (next: string) => {
    setInternal(next);
    if (debounceMs <= 0) {
      onChangeRef.current(next);
    }
  };

  const clear = () => {
    setInternal("");
    onChangeRef.current("");
  };

  const resolvedPlaceholder = placeholder ?? t("Admin.Common.search");

  return (
    <div className="relative w-full sm:w-auto">
      <Search
        size={16}
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
      <input
        type="text"
        role="searchbox"
        value={internal}
        onChange={(e) => handleInputChange(e.target.value)}
        placeholder={resolvedPlaceholder}
        aria-label={resolvedPlaceholder}
        className="h-11 w-full rounded-[10px] border border-transparent bg-muted pl-9 pr-10 text-[15px] text-ink transition-colors duration-(--d-change) placeholder:text-muted-foreground hover:bg-secondary focus:border-input focus:bg-background focus:outline-none focus:ring-2 focus:ring-ring sm:w-[260px] md:h-10 md:text-sm"
      />
      {internal && (
        <button
          type="button"
          onClick={clear}
          aria-label={t("Admin.Counter.clearSearch")}
          className="d-fade absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
