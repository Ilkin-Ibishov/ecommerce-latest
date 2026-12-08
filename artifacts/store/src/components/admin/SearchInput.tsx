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
        size={13}
        aria-hidden="true"
        className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
      />
      <input
        type="text"
        role="searchbox"
        value={internal}
        onChange={(e) => handleInputChange(e.target.value)}
        placeholder={resolvedPlaceholder}
        aria-label={resolvedPlaceholder}
        className="pl-8 pr-8 py-1.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring w-full sm:w-48"
      />
      {internal && (
        <button
          type="button"
          onClick={clear}
          aria-label={t("Admin.Counter.clearSearch")}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded"
        >
          <X size={13} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
