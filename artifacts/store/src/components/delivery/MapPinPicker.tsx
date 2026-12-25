import { useEffect, useRef, useState } from "react";
import { Check, Crosshair, Loader2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { mapSearchKey, reverseGeocode } from "@/lib/maps/geoapify";
import { isInAzerbaijan, roundCoord, type DeliveryPin } from "@/lib/maps/location";
import { MapPlaceSearch } from "./MapPlaceSearch";
import { useMapPin } from "./useMapPin";

interface MapPinPickerProps {
  value: DeliveryPin | null;
  city?: string;
  onChange: (pin: DeliveryPin | null) => void;
  /** Address text from reverse-geocoding "My location"; checkout fills the input only when it is empty. */
  onAddressSuggested?: (address: string) => void;
  /** The place the customer picked in the search: an explicit choice, so checkout puts it into the address. */
  onAddressPicked?: (address: string) => void;
  idPrefix: string;
}

type Problem = "outside" | "locationDenied" | null;

const PROBLEM_KEYS = {
  outside: "Delivery.mapOutside",
  locationDenied: "Delivery.mapLocationDenied",
} as const;

/**
 * #595 (docs/archive/design-notes/free-checkout-map.md): free cardless map pin picker (MapLibre GL JS + OpenFreeMap).
 * Both "Mark on the map" and one-tap "My location" are always visible under the address field; address search and
 * reverse geocoding activate when VITE_MAP_SEARCH_KEY is set. The text address stays required.
 */
export function MapPinPicker({ value, city, onChange, onAddressSuggested, onAddressPicked, idPrefix }: MapPinPickerProps) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const [locating, setLocating] = useState(false);
  const container = useRef<HTMLDivElement | null>(null);
  const reverseAbort = useRef<AbortController | null>(null);
  const language = locale === "ru" ? "ru" : locale === "en" ? "en" : "az";
  const hasSearchKey = Boolean(mapSearchKey());
  const change = (pin: DeliveryPin | null) => { setProblem(null); onChange(pin); };
  const { status, focus } = useMapPin({
    open, container, value, city, onChange: change, onOutside: () => setProblem("outside"),
  });

  useEffect(() => () => { reverseAbort.current?.abort(); }, []);

  const locate = () => {
    if (!navigator.geolocation) { setProblem("locationDenied"); return; }
    setLocating(true);
    setProblem(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        const point = { lat: roundCoord(coords.latitude), lng: roundCoord(coords.longitude) };
        if (!isInAzerbaijan(point)) { setProblem("outside"); return; }
        change({ ...point, source: "pin" });
        focus();
        setOpen(true);
        if (hasSearchKey && onAddressSuggested) {
          reverseAbort.current?.abort();
          const controller = new AbortController();
          reverseAbort.current = controller;
          void reverseGeocode({ lat: point.lat, lng: point.lng, language, signal: controller.signal }).then((address) => {
            if (!controller.signal.aborted && address) onAddressSuggested(address);
          });
        }
      },
      () => { setLocating(false); setProblem("locationDenied"); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const locateButton = (
    <Button type="button" variant="outline" onClick={locate} disabled={locating} aria-busy={locating}>
      {locating ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Crosshair aria-hidden="true" />}
      {locating ? t("Delivery.mapLocating") : t("Delivery.mapMyLocation")}
    </Button>
  );

  if (!open) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>
            <MapPin aria-hidden="true" />
            {value ? t("Delivery.mapChange") : t("Delivery.mapOpen")}
          </Button>
          {locateButton}
          {value && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
              <Check aria-hidden="true" className="size-3.5" />
              {t("Delivery.mapPinSet")}
            </span>
          )}
        </div>
        {problem && <Notice tone="warning">{t(PROBLEM_KEYS[problem])}</Notice>}
      </div>
    );
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-card p-3" aria-label={t("Delivery.mapTitle")} role="group">
      {/* Search needs no WebGL, so it stays when the map itself fails to load. */}
      {hasSearchKey && (
        <MapPlaceSearch
          idPrefix={idPrefix} language={language} city={city} onOutside={() => setProblem("outside")}
          onPick={(pin, address) => { change(pin); focus(); (onAddressPicked ?? onAddressSuggested)?.(address); }}
        />
      )}
      {status === "failed" ? (
        <Notice tone="warning">{t("Delivery.mapFailed")}</Notice>
      ) : (
        <>
          <div className="relative h-60 w-full overflow-hidden rounded-[10px] border border-border bg-muted">
            <div ref={container} className="h-full w-full" data-testid={`${idPrefix}-map`} />
            {status === "loading" && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 bg-muted/80 text-sm text-muted-foreground">
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                {t("Delivery.mapLoading")}
              </div>
            )}
          </div>
          <p className="text-[13px] text-muted-foreground">{status === "loading" ? t("Delivery.mapLoading") : t("Delivery.mapHint")}</p>
        </>
      )}
      {problem && <Notice tone="warning">{t(PROBLEM_KEYS[problem])}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        {locateButton}
        {value && (
          <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => change(null)}>
            {t("Delivery.mapClear")}
          </Button>
        )}
        <Button type="button" variant="secondary" className="ml-auto" onClick={() => setOpen(false)}>
          {t("Delivery.mapDone")}
        </Button>
      </div>
    </div>
  );
}
