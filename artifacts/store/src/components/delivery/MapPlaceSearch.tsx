import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import { preconnectMapSearch, searchPlaces, type PlaceSuggestion } from "@/lib/maps/geoapify";
import { cityCenter, isInAzerbaijan, roundCoord, type DeliveryPin } from "@/lib/maps/location";

interface MapPlaceSearchProps {
  idPrefix: string;
  language: string;
  city?: string;
  /** A picked suggestion with its point and formatted address. */
  onPick: (pin: DeliveryPin, address: string) => void;
  onOutside: () => void;
}

const MIN_CHARS = 3;
// #628: 200 ms keeps typing smooth while suggestions follow quickly; the cache in geoapify.ts absorbs the extra calls.
const DEBOUNCE_MS = 200;

/**
 * #595: cardless Azerbaijan-filtered address autocomplete backed by Geoapify.
 * Supports keyboard navigation (ArrowDown/ArrowUp/Enter/Escape), click-outside dismiss, and required attribution.
 */
export function MapPlaceSearch({ idPrefix, language, city, onPick, onOutside }: MapPlaceSearchProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  /** "searching" from the first keystroke, so the box never looks dead; "empty" when the answer had no place. */
  const [phase, setPhase] = useState<"idle" | "searching" | "empty">("idle");
  const root = useRef<HTMLDivElement | null>(null);
  const request = useRef(0);
  const picked = useRef<string | null>(null);

  useEffect(() => {
    const input = query.trim();
    if (input.length < MIN_CHARS || query === picked.current) {
      setSuggestions([]);
      setActiveIndex(-1);
      setPhase("idle");
      return;
    }
    setPhase("searching");
    const id = ++request.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchPlaces({
        query: input,
        language,
        bias: cityCenter(city),
        signal: controller.signal,
      }).then((found) => {
        if (id !== request.current) return;
        setSuggestions(found);
        setActiveIndex(-1);
        setPhase(found.length > 0 ? "idle" : "empty");
      });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, language, city]);

  useEffect(() => { preconnectMapSearch(); }, []);

  useEffect(() => {
    if (suggestions.length === 0) return;
    const handleOutside = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) {
        setSuggestions([]);
        setActiveIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [suggestions.length]);

  const pick = (item: PlaceSuggestion) => {
    setSuggestions([]);
    setActiveIndex(-1);
    setPhase("idle");
    request.current++;
    const point = { lat: roundCoord(item.lat), lng: roundCoord(item.lng) };
    if (!isInAzerbaijan(point)) { onOutside(); return; }
    picked.current = item.label;
    setQuery(item.label);
    onPick({ ...point, source: "autocomplete", placeId: item.placeId }, item.address);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (suggestions.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => (i + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      pick(suggestions[activeIndex]!);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setSuggestions([]);
      setActiveIndex(-1);
    }
  };

  const listId = `${idPrefix}-map-suggestions`;
  const activeOptionId = activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined;

  return (
    <div ref={root} className="space-y-1">
      <div className="relative">
        <Input
          id={`${idPrefix}-map-search`} size="touch" className="rounded-[10px]" value={query} maxLength={200}
          placeholder={t("Delivery.mapSearchPlaceholder")} aria-label={t("Delivery.mapSearchPlaceholder")}
          aria-controls={listId} aria-expanded={suggestions.length > 0} aria-activedescendant={activeOptionId}
          aria-autocomplete="list" role="combobox" autoComplete="off" onKeyDown={onKeyDown}
          onChange={(e) => { picked.current = null; setQuery(e.target.value); }}
        />
        {suggestions.length > 0 && (
          <ul id={listId} role="listbox" className="absolute z-20 mt-1 w-full overflow-hidden rounded-[10px] border border-border bg-background shadow-md">
            {suggestions.map((s, index) => (
              <li key={s.placeId} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex}>
                <button
                  type="button"
                  className={`min-h-[44px] w-full px-3 py-2.5 text-left text-sm hover:bg-muted ${index === activeIndex ? "bg-muted" : ""}`}
                  onClick={() => pick(s)}
                >
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p role="status" aria-live="polite" className="min-h-[1rem] text-[13px] text-muted-foreground">
        {phase === "searching" && suggestions.length === 0 ? t("Delivery.mapSearching") : phase === "empty" ? t("Delivery.mapSearchEmpty") : ""}
      </p>
      <p className="text-right text-[11px] text-muted-foreground">
        <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">
          {t("Delivery.mapSearchAttribution")}
        </a>
      </p>
    </div>
  );
}
