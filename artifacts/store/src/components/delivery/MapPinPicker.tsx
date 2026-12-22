import { useRef, useState } from "react";
import { Crosshair, MapPin } from "lucide-react";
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
  /** Suggested address text from search or reverse-geocoding; checkout fills the input only when it is empty. */
  onAddressSuggested?: (address: string) => void;
  idPrefix: string;
}

type Problem = "outside" | "locationDenied" | null;

/**
 * #595 (docs/design-notes/free-checkout-map.md): free cardless map pin picker (MapLibre GL JS + OpenFreeMap).
 * Both "Mark on the map" and one-tap "My location" are always visible under the address field; address search and
 * reverse geocoding activate when VITE_MAP_SEARCH_KEY is set. The text address stays required.
 */
export function MapPinPicker({ value, city, onChange, onAddressSuggested, idPrefix }: MapPinPickerProps) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const [locating, setLocating] = useState(false);
  const container = useRef<HTMLDivElement | null>(null);
  const language = locale === "ru" ? "ru" : locale === "en" ? "en" : "az";
  const hasSearchKey = Boolean(mapSearchKey());
  const change = (pin: DeliveryPin | null) => { setProblem(null); onChange(pin); };
  const { status, focus } = useMapPin({
    open, container, value, city, onChange: change, onOutside: () => setProblem("outside"),
  });

  const locate = () => {
    if (!navigator.geolocation) { setProblem("locationDenied"); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        const point = { lat: roundCoord(coords.latitude), lng: roundCoord(coords.longitude) };
        if (!isInAzerbaijan(point)) { setProblem("outside"); return; }
        change({ ...point, source: "pin" });
        focus();
        setOpen(true);
        if (hasSearchKey && onAddressSuggested) {
          void reverseGeocode({ lat: point.lat, lng: point.lng, language }).then((address) => {
            if (address) onAddressSuggested(address);
          });
        }
      },
      () => { setLocating(false); setProblem("locationDenied"); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  if (!open) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>
            <MapPin aria-hidden="true" />
            {value ? t("Delivery.mapChange") : t("Delivery.mapOpen")}
          </Button>
          <Button type="button" variant="outline" onClick={locate} disabled={locating}>
            <Crosshair aria-hidden="true" />
            {t("Delivery.mapMyLocation")}
          </Button>
          {value && <span className="text-sm text-muted-foreground">{t("Delivery.mapPinSet")}</span>}
        </div>
        {problem && <Notice tone="warning">{t(problem === "outside" ? "Delivery.mapOutside" : "Delivery.mapLocationDenied")}</Notice>}
      </div>
    );
  }

  return (
    <div className="space-y-2" aria-label={t("Delivery.mapTitle")} role="group">
      {status === "failed" ? (
        <Notice tone="warning">{t("Delivery.mapFailed")}</Notice>
      ) : (
        <>
          {hasSearchKey && (
            <MapPlaceSearch
              idPrefix={idPrefix} language={language} city={city} onOutside={() => setProblem("outside")}
              onPick={(pin, address) => { change(pin); focus(); onAddressSuggested?.(address); }}
            />
          )}
          <div ref={container} className="h-60 w-full overflow-hidden rounded-[10px] bg-muted" data-testid={`${idPrefix}-map`} />
          <p className="text-[13px] text-muted-foreground">{status === "loading" ? t("Delivery.mapLoading") : t("Delivery.mapHint")}</p>
        </>
      )}
      {problem && <Notice tone="warning">{t(problem === "outside" ? "Delivery.mapOutside" : "Delivery.mapLocationDenied")}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={locate} disabled={locating}>
          <Crosshair aria-hidden="true" />
          {t("Delivery.mapMyLocation")}
        </Button>
        {value && <Button type="button" variant="ghost" onClick={() => change(null)}>{t("Delivery.mapClear")}</Button>}
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{t("Delivery.mapDone")}</Button>
      </div>
    </div>
  );
}
