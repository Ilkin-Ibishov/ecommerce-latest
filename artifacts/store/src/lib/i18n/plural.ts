import { fill } from "./fill";

export type PluralForm = "one" | "few" | "many";

/** Russian cardinal plural category for integer counts. */
export function ruPluralForm(count: number): PluralForm {
  const n = Math.abs(Math.trunc(count));
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod10 === 1 && mod100 !== 11) return "one";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return "few";
  return "many";
}

export interface PluralKeys {
  one: string;
  few: string;
  many: string;
}

/** Picks the pluralized message key for `count` (RU: one/few/many; EN: one/many; AZ: many). */
export function pluralKey(locale: string | undefined, count: number, keys: PluralKeys): string {
  if (locale === "ru") return keys[ruPluralForm(count)];
  if (locale === "en") return Math.abs(Math.trunc(count)) === 1 ? keys.one : keys.many;
  return keys.many;
}

/** The "{count} results for "{query}"" line of an admin list search, in the locale's plural form (#909). */
export function resultCountText(
  t: (key: string) => string,
  locale: string | undefined,
  keys: PluralKeys,
  count: number,
  query: string,
): string {
  return fill(t(pluralKey(locale, count, keys)), { count, query });
}
