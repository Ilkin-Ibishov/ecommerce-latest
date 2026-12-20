import { useState } from "react";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { googleMapsUrl, type MapPoint } from "@/lib/maps/map-links";

type ErrorCode = "unknown_format" | "not_google" | "outside_azerbaijan" | "unreachable" | "failed";
const ERROR_KEYS = {
  unknown_format: "Admin.OrderDesk.locationUnknown",
  not_google: "Admin.OrderDesk.locationNotGoogle",
  outside_azerbaijan: "Admin.OrderDesk.locationOutside",
  unreachable: "Admin.OrderDesk.locationUnreachable",
  failed: "Admin.OrderDesk.locationUnreachable",
} as const satisfies Record<ErrorCode, string>;

/**
 * #505 (spec 12.2, FR-23, E-20): staff paste the location a customer sent on WhatsApp (a Google Maps link or
 * "lat, lng"); the server reads the pin. A link it cannot read shows a message, and the order still goes through
 * with the text address.
 */
export function LocationLinkField({ value, onChange, address, disabled }: {
  value: MapPoint | null;
  onChange: (point: MapPoint | null) => void;
  address: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);

  const check = async () => {
    const input = text.trim();
    if (!input) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl("/admin/location-link"), { method: "POST", body: JSON.stringify({ text: input }) });
      const body = (await res.json().catch(() => ({}))) as { lat?: number; lng?: number; code?: string };
      if (res.ok && typeof body.lat === "number" && typeof body.lng === "number") {
        onChange({ lat: body.lat, lng: body.lng });
      } else {
        onChange(null);
        setError(body.code && body.code in ERROR_KEYS ? (body.code as ErrorCode) : "failed");
      }
    } catch {
      onChange(null);
      setError("failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Field label={t("Admin.OrderDesk.locationLink")} hint={t("Admin.OrderDesk.locationHint")} error={error ? t(ERROR_KEYS[error]) : undefined}>
      <div className="space-y-2">
        <div className="flex gap-2">
          <Input value={text} maxLength={2000} disabled={disabled} placeholder="https://maps.app.goo.gl/…"
            onChange={(e) => { setText(e.target.value); setError(null); if (value) onChange(null); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void check(); } }} />
          <Button type="button" variant="outline" onClick={() => void check()} disabled={disabled || busy || !text.trim()}>
            {t("Admin.OrderDesk.locationCheck")}
          </Button>
        </div>
        {value && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <MapPin size={14} aria-hidden="true" className="text-muted-foreground" />
            <span>{t("Admin.OrderDesk.locationFound")}</span>
            <a href={googleMapsUrl(address, value)} target="_blank" rel="noopener noreferrer" className="d-link">
              {t("Admin.OrderDetail.openInGoogleMaps")}
            </a>
            <button type="button" className="text-muted-foreground underline" onClick={() => { onChange(null); setText(""); }}>
              {t("Admin.OrderDesk.locationClear")}
            </button>
          </p>
        )}
      </div>
    </Field>
  );
}
