import { useId, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { feeOf, type DeliveryOptions } from "@/lib/delivery";

interface DeliveryPickerProps {
  options: DeliveryOptions;
  city: string;
  methodId: string;
  /** Goods after discount, for the fee each method shows. */
  goods: number;
  onCityChange: (city: string) => void;
  onMethodChange: (methodId: string) => void;
  cityError?: string;
  methodError?: string;
  disabled?: boolean;
}

const FIELD =
  "h-11 w-full appearance-none bg-none [-webkit-appearance:none] [-moz-appearance:none] rounded-[10px] border bg-background pl-3.5 pr-10 text-[15px] text-ink transition-colors duration-[120ms] " +
  "focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-60";

const CITY_FILTER_THRESHOLD = 12;

function normalizeCityQuery(text: string): string {
  return text
    .toLocaleLowerCase("az")
    .replace(/ə/g, "e")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g");
}

/**
 * S10: the city (one fixed list) and the delivery method, with each method's fee for these goods. Used at checkout,
 * on the phone-order form and in the order edit. A store with no method shows nothing: its old fee rule applies.
 */
export function DeliveryPicker({ options, city, methodId, goods, onCityChange, onMethodChange, cityError, methodError, disabled }: DeliveryPickerProps) {
  const { t } = useI18n();
  const cityId = useId();
  const cityErrId = useId();
  const methodErrId = useId();
  const [cityQuery, setCityQuery] = useState("");
  if (!options.hasMethods && !options.failed) return null;

  const showCityFilter = options.cities.length > CITY_FILTER_THRESHOLD;
  const normalizedQuery = showCityFilter ? normalizeCityQuery(cityQuery.trim()) : "";
  const visibleCities = normalizedQuery
    ? options.cities.filter((c) => c.name === city || normalizeCityQuery(c.name).includes(normalizedQuery))
    : options.cities;
  const regions = [...new Set(visibleCities.map((c) => c.region))];
  const eta = (min: number | null, max: number | null) => {
    if (min === null && max === null) return null;
    if (min === null || max === null || min === max) return t("Delivery.etaOne").replace("{days}", String(min ?? max));
    return t("Delivery.eta").replace("{min}", String(min)).replace("{max}", String(max));
  };

  return (
    <div className="space-y-5" data-testid="delivery-picker">
      <div className="space-y-1.5">
        <label htmlFor={cityId} className="block text-sm font-medium text-ink">
          {t("Delivery.cityLabel")} <span aria-hidden="true" className="text-destructive">*</span>
        </label>
        {showCityFilter && (
          <div className="relative max-w-md">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
            <input
              type="search"
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              disabled={disabled}
              placeholder={t("Common.search")}
              aria-label={t("Common.search")}
              className="h-10 w-full rounded-[10px] border border-input bg-background pl-9 pr-3 text-sm text-ink placeholder:text-subtle transition-colors duration-[120ms] hover:border-ink/40 focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-60"
            />
          </div>
        )}
        <div className="relative max-w-md">
          <select
            id={cityId}
            value={city}
            onChange={(e) => onCityChange(e.target.value)}
            autoComplete="address-level2"
            required
            disabled={disabled}
            aria-invalid={cityError ? true : undefined}
            aria-describedby={cityError ? cityErrId : undefined}
            className={cn(FIELD, cityError ? "border-destructive" : "border-input hover:border-ink/40")}
          >
            <option value="">{t("Delivery.cityPlaceholder")}</option>
            {regions.map((region) => (
              <optgroup key={region} label={region}>
                {visibleCities.filter((c) => c.region === region).map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </optgroup>
            ))}
            {normalizedQuery && visibleCities.length === 0 && (
              <option value="" disabled>{t("Search.noResults")}</option>
            )}
          </select>
          <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-subtle" />
        </div>
        {cityError && <p id={cityErrId} className="text-xs text-destructive">{cityError}</p>}
      </div>

      <fieldset className="space-y-2" aria-describedby={methodError ? methodErrId : undefined} disabled={disabled}>
        <legend className="mb-2 text-sm font-medium text-ink">{t("Delivery.methodLegend")}</legend>
        {options.failed && <p className="text-sm text-destructive">{t("Delivery.loadFailed")}</p>}
        {!options.failed && !city && <p className="rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">{t("Delivery.chooseCityFirst")}</p>}
        {!options.failed && city && !options.loading && options.methods.length === 0 && (
          <p className="text-sm text-muted-foreground" role="status">{t("Delivery.noMethodForCity")}</p>
        )}
        {city && options.methods.map((m, i) => {
          const { fee, remaining } = feeOf(m, goods);
          const when = eta(m.eta_min_days, m.eta_max_days);
          return (
            <label
              key={m.id}
              style={{ "--i": i } as React.CSSProperties}
              className={cn(
                "d-rise flex cursor-pointer items-center gap-3.5 rounded-xl border bg-background p-4 transition-[border-color,box-shadow,background-color] duration-[120ms] ease-d",
                "hover:border-ink/40 has-[:checked]:border-ink has-[:checked]:shadow-[inset_0_0_0_1px_hsl(var(--foreground))]",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
                methodError ? "border-destructive" : "border-input",
              )}
            >
              <input
                type="radio"
                name={`delivery-method-${cityId}`}
                value={m.id}
                checked={methodId === m.id}
                onChange={() => onMethodChange(m.id)}
                className="size-5 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-subtle bg-background transition-[border-width,border-color] duration-[120ms] ease-d checked:border-[6px] checked:border-primary focus:outline-none"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-[15px] font-medium text-ink">{m.name}</span>
                  <span className={cn("tabular shrink-0 text-[15px] font-semibold", fee === 0 ? "text-success" : "text-ink")}>
                    {fee === 0 ? t("Delivery.free") : `${fee.toFixed(2)} AZN`}
                  </span>
                </span>
                <span className="mt-0.5 block text-[13px] text-muted-foreground">
                  {[m.is_pickup ? t("Delivery.pickup") : null, when,
                    remaining !== null ? t("Delivery.freeRemaining").replace("{amount}", remaining.toFixed(2)) : null]
                    .filter(Boolean).join(" · ")}
                </span>
              </span>
            </label>
          );
        })}
        {methodError && <p id={methodErrId} className="text-xs text-destructive">{methodError}</p>}
      </fieldset>
    </div>
  );
}
