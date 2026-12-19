import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import type { MapsApi, PlacePrediction, SessionToken } from "@/lib/maps/google-maps";
import { DEFAULT_MAP_CENTER, isInAzerbaijan, roundCoord, type DeliveryPin } from "@/lib/maps/location";

interface MapPlaceSearchProps {
  api: MapsApi;
  idPrefix: string;
  language: string;
  /** A picked suggestion with its point and the address text Google gives for it. */
  onPick: (pin: DeliveryPin, address: string) => void;
  onOutside: () => void;
}

const MIN_CHARS = 3;
const DEBOUNCE_MS = 350;

/**
 * #502: address search with Places API (New) suggestions, limited to Azerbaijan. One session token covers the typing
 * and the pick, so Google bills them as one session; a new token starts after each pick.
 */
export function MapPlaceSearch({ api, idPrefix, language, onPick, onOutside }: MapPlaceSearchProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlacePrediction[]>([]);
  const token = useRef<SessionToken | null>(null);
  const request = useRef(0);
  // The text of the last pick: showing it in the box must not start a new, billed search.
  const picked = useRef<string | null>(null);

  useEffect(() => {
    const input = query.trim();
    if (input.length < MIN_CHARS || query === picked.current) { setSuggestions([]); return; }
    const id = ++request.current;
    const timer = window.setTimeout(() => {
      token.current ??= new api.AutocompleteSessionToken();
      api.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input, sessionToken: token.current, includedRegionCodes: ["az"], language, locationBias: DEFAULT_MAP_CENTER,
      }).then(
        ({ suggestions: found }) => {
          if (id !== request.current) return;
          setSuggestions(found.flatMap((s) => (s.placePrediction ? [s.placePrediction] : [])).slice(0, 5));
        },
        () => { if (id === request.current) setSuggestions([]); },
      );
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query, api, language]);

  const pick = async (prediction: PlacePrediction) => {
    setSuggestions([]);
    request.current++;
    try {
      const { place } = await prediction.toPlace().fetchFields({ fields: ["id", "location", "formattedAddress"] });
      token.current = null;
      if (!place.location) return;
      const point = { lat: roundCoord(place.location.lat()), lng: roundCoord(place.location.lng()) };
      if (!isInAzerbaijan(point)) { onOutside(); return; }
      picked.current = prediction.text.text;
      setQuery(prediction.text.text);
      onPick({ ...point, source: "autocomplete", placeId: place.id }, place.formattedAddress ?? prediction.text.text);
    } catch {
      token.current = null;
    }
  };

  const listId = `${idPrefix}-map-suggestions`;
  return (
    <div className="relative">
      <Input
        id={`${idPrefix}-map-search`} size="touch" className="rounded-[10px]" value={query} maxLength={200}
        placeholder={t("Delivery.mapSearchPlaceholder")} aria-label={t("Delivery.mapSearchPlaceholder")}
        aria-controls={listId} aria-expanded={suggestions.length > 0} role="combobox" autoComplete="off"
        onChange={(e) => { picked.current = null; setQuery(e.target.value); }}
      />
      {suggestions.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 w-full overflow-hidden rounded-[10px] border bg-background shadow-md">
          {suggestions.map((s) => (
            <li key={s.placeId} role="option" aria-selected={false}>
              <button type="button" className="w-full px-3 py-2.5 text-left text-sm hover:bg-muted" onClick={() => void pick(s)}>
                {s.text.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
