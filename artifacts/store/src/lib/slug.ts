const SLUG_CHAR_MAP: Record<string, string> = {
  // Azerbaijani
  ə: "e", ş: "s", ç: "c", ğ: "g", ö: "o", ü: "u", ı: "i",
  // Russian Cyrillic
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh",
  з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

/** Convert a title string to a URL-friendly slug, transliterating AZ/RU characters. */
export function generateSlug(text: string): string {
  return Array.from(text.replace(/İ/g, "i").toLowerCase().trim())
    .map((ch) => SLUG_CHAR_MAP[ch] ?? ch)
    .join("")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s_-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Slug for a product or category address: the title cut to `max` characters, never ending in a hyphen. Empty when nothing usable is left. */
export function slugFromTitle(text: string, max = 60): string {
  return generateSlug(text).slice(0, max).replace(/-+$/, "");
}

/** Same shape the API accepts for a slug. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
