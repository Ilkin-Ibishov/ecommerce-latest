import { useRef, useState } from "react";
import { Crosshair, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { mapsBrowserKey } from "@/lib/maps/google-maps";
import { isInAzerbaijan, roundCoord, type DeliveryPin } from "@/lib/maps/location";
import { MapPlaceSearch } from "./MapPlaceSearch";
import { useMapPin } from "./useMapPin";

interface MapPinPickerProps {
  value: DeliveryPin | null;
  onChange: (pin: DeliveryPin | null) => void;
  /** A picked suggestion's address text; checkout fills its address field with it when that field is empty. */
  onAddressSuggested?: (address: string) => void;
  idPrefix: string;
}

type Problem = "outside" | "locationDenied" | null;

/**
 * #502 (docs/design-notes/delivery-v2-phase-2.md §2.3, spec FR-17): an optional map pin under the text address. The
 * map loads only when the customer opens it. They can search an address (Google suggestions in Azerbaijan), click or
 * drag the pin, or use their own location. Without a key, or when the map fails, the text address alone is used, as
 * before. The pin never replaces the text address, which stays required.
 */
export function MapPinPicker({ value, onChange, onAddressSuggested, idPrefix }: MapPinPickerProps) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const [locating, setLocating] = useState(false);
  const container = useRef<HTMLDivElement | null>(null);
  const language = locale === "ru" ? "ru" : locale === "en" ? "en" : "az";
  const change = (pin: DeliveryPin | null) => { setProblem(null); onChange(pin); };
  const { status, api, focus } = useMapPin({
    open, container, value, onChange: change, onOutside: () => setProblem("outside"), language,
  });

  if (!mapsBrowserKey()) return null;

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
      },
      () => { setLocating(false); setProblem("locationDenied"); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          <MapPin aria-hidden="true" />
          {value ? t("Delivery.mapChange") : t("Delivery.mapOpen")}
        </Button>
        {value && <span className="text-sm text-muted-foreground">{t("Delivery.mapPinSet")}</span>}
      </div>
    );
  }

  return (
    <div className="space-y-2" aria-label={t("Delivery.mapTitle")} role="group">
      {status === "failed" ? (
        <Notice tone="warning">{t("Delivery.mapFailed")}</Notice>
      ) : (
        <>
          {api && (
            <MapPlaceSearch
              api={api} idPrefix={idPrefix} language={language} onOutside={() => setProblem("outside")}
              onPick={(pin, address) => { change(pin); focus(); onAddressSuggested?.(address); }}
            />
          )}
          <div ref={container} className="h-60 w-full overflow-hidden rounded-[10px] bg-muted" data-testid={`${idPrefix}-map`} />
          <p className="text-[13px] text-muted-foreground">{status === "loading" ? t("Delivery.mapLoading") : t("Delivery.mapHint")}</p>
        </>
      )}
      {problem && <Notice tone="warning">{t(problem === "outside" ? "Delivery.mapOutside" : "Delivery.mapLocationDenied")}</Notice>}
      <div className="flex flex-wrap gap-2">
        {status !== "failed" && (
          <Button type="button" variant="outline" onClick={locate} disabled={locating}>
            <Crosshair aria-hidden="true" />
            {t("Delivery.mapMyLocation")}
          </Button>
        )}
        {value && <Button type="button" variant="ghost" onClick={() => change(null)}>{t("Delivery.mapClear")}</Button>}
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{t("Delivery.mapDone")}</Button>
      </div>
    </div>
  );
}
