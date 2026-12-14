import { useId } from "react";
import { useI18n } from "@/lib/i18n/context";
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
  "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60";

/**
 * S10: the city (one fixed list) and the delivery method, with each method's fee for these goods. Used at checkout,
 * on the phone-order form and in the order edit. A store with no method shows nothing: its old fee rule applies.
 */
export function DeliveryPicker({ options, city, methodId, goods, onCityChange, onMethodChange, cityError, methodError, disabled }: DeliveryPickerProps) {
  const { t } = useI18n();
  const cityId = useId();
  const cityErrId = useId();
  const methodErrId = useId();
  if (!options.hasMethods && !options.failed) return null;

  const regions = [...new Set(options.cities.map((c) => c.region))];
  const eta = (min: number | null, max: number | null) => {
    if (min === null && max === null) return null;
    if (min === null || max === null || min === max) return t("Delivery.etaOne").replace("{days}", String(min ?? max));
    return t("Delivery.eta").replace("{min}", String(min)).replace("{max}", String(max));
  };

  return (
    <div className="space-y-4" data-testid="delivery-picker">
      <div className="space-y-1">
        <label htmlFor={cityId} className="block text-sm font-medium">
          {t("Delivery.cityLabel")} <span aria-hidden="true" className="text-destructive">*</span>
        </label>
        <select
          id={cityId}
          value={city}
          onChange={(e) => onCityChange(e.target.value)}
          autoComplete="address-level2"
          required
          disabled={disabled}
          aria-invalid={cityError ? true : undefined}
          aria-describedby={cityError ? cityErrId : undefined}
          className={`${FIELD} ${cityError ? "border-destructive" : "border-border"}`}
        >
          <option value="">{t("Delivery.cityPlaceholder")}</option>
          {regions.map((region) => (
            <optgroup key={region} label={region}>
              {options.cities.filter((c) => c.region === region).map((c) => (
                <option key={c.name} value={c.name}>{c.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        {cityError && <p id={cityErrId} className="text-destructive text-xs">{cityError}</p>}
      </div>

      <fieldset className="space-y-2" aria-describedby={methodError ? methodErrId : undefined} disabled={disabled}>
        <legend className="text-sm font-medium mb-1">{t("Delivery.methodLegend")}</legend>
        {options.failed && <p className="text-sm text-destructive">{t("Delivery.loadFailed")}</p>}
        {!options.failed && !city && <p className="text-sm text-muted-foreground">{t("Delivery.chooseCityFirst")}</p>}
        {!options.failed && city && !options.loading && options.methods.length === 0 && (
          <p className="text-sm text-muted-foreground" role="status">{t("Delivery.noMethodForCity")}</p>
        )}
        {city && options.methods.map((m) => {
          const { fee, remaining } = feeOf(m, goods);
          const when = eta(m.eta_min_days, m.eta_max_days);
          return (
            <label
              key={m.id}
              className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer has-[:checked]:border-primary has-[:checked]:bg-primary/5 ${methodError ? "border-destructive" : "border-border"}`}
            >
              <input
                type="radio"
                name={`delivery-method-${cityId}`}
                value={m.id}
                checked={methodId === m.id}
                onChange={() => onMethodChange(m.id)}
                className="mt-1 accent-primary"
              />
              <span className="flex-1 min-w-0">
                <span className="flex justify-between gap-2 text-sm font-medium">
                  <span>{m.name}</span>
                  <span>{fee === 0 ? t("Delivery.free") : `${fee.toFixed(2)} AZN`}</span>
                </span>
                <span className="block text-xs text-muted-foreground">
                  {[m.is_pickup ? t("Delivery.pickup") : null, when,
                    remaining !== null ? t("Delivery.freeRemaining").replace("{amount}", remaining.toFixed(2)) : null]
                    .filter(Boolean).join(" · ")}
                </span>
              </span>
            </label>
          );
        })}
        {methodError && <p id={methodErrId} className="text-destructive text-xs">{methodError}</p>}
      </fieldset>
    </div>
  );
}
