// ─── Types ────────────────────────────────────────────────────────────────────

export type Locale = "az" | "ru" | "en";

export interface PageTranslation {
  id?: string;
  locale: Locale;
  title: string;
  content: string;
  meta_title: string;
  meta_description: string;
}

export interface PageData {
  id: string;
  slug: string;
  is_system: boolean;
  published: boolean;
  show_in_header: boolean;
  show_in_footer: boolean;
  sort_order: number;
  page_translations?: Array<{
    id: string;
    locale: string;
    title: string;
    content?: string | null;
    meta_title?: string | null;
    meta_description?: string | null;
  }>;
}

export const LOCALES: Locale[] = ["az", "ru", "en"];
export const LOCALE_LABELS: Record<Locale, string> = { az: "Azərbaycan", ru: "Русский", en: "English" };

export function createEmptyTranslations(): Record<Locale, PageTranslation> {
  return {
    az: { locale: "az", title: "", content: "", meta_title: "", meta_description: "" },
    ru: { locale: "ru", title: "", content: "", meta_title: "", meta_description: "" },
    en: { locale: "en", title: "", content: "", meta_title: "", meta_description: "" },
  };
}

export function cloneTranslations(
  source: Record<Locale, PageTranslation>,
): Record<Locale, PageTranslation> {
  return {
    az: { ...source.az },
    ru: { ...source.ru },
    en: { ...source.en },
  };
}

/** Normalize TipTap's empty-document markup ("<p></p>") to an empty string. */
export function normalizeEditorHtml(html: string): string {
  const trimmed = html.trim();
  if (!trimmed) return "";
  const stripped = trimmed.replace(/<p>(?:\s|<br\s*\/?>)*<\/p>/gi, "").trim();
  return stripped.length === 0 ? "" : html;
}

export function isTranslationEmpty(tr: PageTranslation): boolean {
  return (
    !tr.title.trim() &&
    normalizeEditorHtml(tr.content) === "" &&
    !tr.meta_title.trim() &&
    !tr.meta_description.trim()
  );
}

export function isTranslationDirty(
  current: PageTranslation,
  initial: PageTranslation,
): boolean {
  return (
    current.title !== initial.title ||
    normalizeEditorHtml(current.content) !== normalizeEditorHtml(initial.content) ||
    current.meta_title !== initial.meta_title ||
    current.meta_description !== initial.meta_description
  );
}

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

/** Return every locale that changed since load and is not completely empty. */
export function getLocalesToSave(
  current: Record<Locale, PageTranslation>,
  initial: Record<Locale, PageTranslation>,
): Locale[] {
  return LOCALES.filter(
    (locale) =>
      isTranslationDirty(current[locale], initial[locale]) &&
      !isTranslationEmpty(current[locale]),
  );
}
