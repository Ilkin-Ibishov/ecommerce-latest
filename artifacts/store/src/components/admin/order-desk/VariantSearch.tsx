import { useEffect, useId, useRef, useState } from "react";
import type { CounterLookupItem } from "@workspace/api-client-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";

/**
 * Finds a product variant for a manual order or an order edit, with the counter's lookup
 * (name, SKU or barcode; no cost fields). Picking a result hands it to the form and clears the box.
 */
export function VariantSearch({ onPick }: { onPick: (item: CounterLookupItem) => void }) {
  const { t } = useI18n();
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<CounterLookupItem[]>([]);
  const [state, setState] = useState<"idle" | "searching" | "done" | "failed">("idle");
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setItems([]);
      setState("idle");
      return;
    }
    const mine = ++seq.current;
    const timer = setTimeout(async () => {
      setState("searching");
      try {
        const res = await adminFetch(apiUrl(`/admin/counter/lookup?q=${encodeURIComponent(q)}`));
        const body = (await res.json().catch(() => ({}))) as { items?: CounterLookupItem[] };
        if (mine !== seq.current) return;
        if (!res.ok) {
          setItems([]);
          setState("failed");
          return;
        }
        setItems(Array.isArray(body.items) ? body.items : []);
        setState("done");
      } catch {
        if (mine === seq.current) {
          setItems([]);
          setState("failed");
        }
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const pick = (item: CounterLookupItem) => {
    onPick(item);
    setQuery("");
    setItems([]);
    setState("idle");
  };

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="block text-sm font-medium text-ink">{t("Admin.OrderDesk.searchLabel")}</label>
      <Input
        id={inputId}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-describedby={hintId}
        autoComplete="off"
        enterKeyHint="search"
      />
      <p id={hintId} className="text-xs text-muted-foreground">{t("Admin.OrderDesk.searchHint")}</p>
      <div aria-live="polite" className="text-xs text-muted-foreground">
        {state === "searching" && t("Admin.OrderDesk.searching")}
        {state === "done" && items.length === 0 && t("Admin.OrderDesk.noResults")}
        {state === "failed" && <span className="text-destructive">{t("Admin.OrderDesk.lookupFailed")}</span>}
      </div>
      {items.length > 0 && (
        <ul className="d-fade divide-y divide-border overflow-hidden rounded-[12px] border border-border">
          {items.map((item) => {
            const options = item.options.map((o) => o.value).filter(Boolean).join(" · ");
            return (
              <li key={item.variant_id} className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted md:px-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{item.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {[options, item.sku].filter(Boolean).join(" · ")}
                    {item.available !== null && (
                      <> · {t("Admin.OrderDesk.available").replace("{count}", String(item.available))}</>
                    )}
                  </p>
                </div>
                <Money value={item.price} className="text-sm font-semibold text-ink" />
                <button
                  type="button"
                  onClick={() => pick(item)}
                  className="d-press min-h-11 rounded-[10px] border border-input bg-background px-3.5 text-sm font-medium text-ink hover:bg-muted md:min-h-9"
                >
                  {t("Admin.OrderDesk.add")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
