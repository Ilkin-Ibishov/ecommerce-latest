/** Admin date formats: dd.MM.yyyy for every locale (AZ/RU/EN), 24-hour time. */
export const DATE_LOCALE_MAP: Record<string, string> = {
  az: "az-AZ",
  ru: "ru-RU",
  en: "en-US",
};

/** BCP 47 locale tag for storefront `toLocaleDateString` calls. */
export function dateLocaleFor(locale: string): string {
  return DATE_LOCALE_MAP[locale] ?? "en-US";
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatDate(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function formatDateTime(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return `${formatDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
