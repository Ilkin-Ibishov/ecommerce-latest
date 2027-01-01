import { pluralKey } from "@/lib/i18n/plural";

const ETA_KEYS = {
  one: "Delivery.etaSingular",
  few: "Delivery.etaOne",
  many: "Delivery.etaOne",
} as const;

/** Formats a delivery method's min/max day range using locale plural rules. */
export function formatDeliveryEta(
  min: number | null,
  max: number | null,
  locale: string | undefined,
  t: (key: string) => string,
): string | null {
  if (min === null && max === null) return null;
  if (min === null || max === null || min === max) {
    const days = (min ?? max) as number;
    return t(pluralKey(locale, days, ETA_KEYS)).replace("{days}", String(days));
  }
  return t("Delivery.eta").replace("{min}", String(min)).replace("{max}", String(max));
}
