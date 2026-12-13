export const LANGS = ["az", "ru", "en"];
export const LANG_LABELS: Record<string, string> = { az: "Azərbaycan", ru: "Русский", en: "English" };
export const defaultTranslations = LANGS.map((lang_code) => ({ lang_code, title: "", description: "" }));
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const FORM_COPY = {
  en: {
    openingCost: "Cost price (opening average)",
    costFree: "Free (pulsuz)",
    costRequired: "Enter the cost price. Tick Free only if it really cost nothing.",
    costFreeTickRequired: "Cost 0 needs the Free tick.",
    openingStock: "Opening stock",
    stockManagedInInventory: "Read-only (variants total). Manage in Inventory",
    invalidSlug: "Slug must contain only lowercase letters, numbers, and hyphens.",
    invalidOriginalPrice: "Original price must be greater than the current price.",
    originalPriceRequiredOnSale: "Original price is required and must exceed the sale price.",
    duplicateSlug: "This slug is already in use.",
    duplicateSku: "This SKU is already in use.",
    saveConflict: "Could not save product due to a duplicate value.",
  },
  az: {
    openingCost: "Maya dəyəri (ilkin orta)",
    costFree: "Pulsuz",
    costRequired: "Maya dəyərini yazın. Yalnız həqiqətən pulsuzdursa Pulsuz qeyd edin.",
    costFreeTickRequired: "Maya 0 olanda Pulsuz qeyd edilməlidir.",
    openingStock: "İlkin stok",
    stockManagedInInventory: "Yalnız oxumaq üçün (variantların cəmi). İnventarda idarə edin",
    invalidSlug: "Slug yalnız kiçik hərflər, rəqəmlər və defisdən ibarət olmalıdır.",
    invalidOriginalPrice: "Əvvəlki qiymət cari qiymətdən böyük olmalıdır.",
    originalPriceRequiredOnSale: "Endirimdə olan məhsul üçün əvvəlki qiymət tələb olunur.",
    duplicateSlug: "Bu slug artıq istifadə olunur.",
    duplicateSku: "Bu SKU artıq istifadə olunur.",
    saveConflict: "Təkrarlanan dəyər səbəbindən məhsul yadda saxlanılmadı.",
  },
  ru: {
    openingCost: "Себестоимость (начальная средняя)",
    costFree: "Бесплатно (pulsuz)",
    costRequired: "Укажите себестоимость. Отметьте «Бесплатно», только если товар ничего не стоил.",
    costFreeTickRequired: "Для себестоимости 0 нужна отметка «Бесплатно».",
    openingStock: "Начальный остаток",
    stockManagedInInventory: "Только чтение (сумма вариантов). Управляйте на складе",
    invalidSlug: "Slug должен содержать только строчные буквы, цифры и дефисы.",
    invalidOriginalPrice: "Старая цена должна быть больше текущей цены.",
    originalPriceRequiredOnSale: "Для товара по акции требуется указать старую цену.",
    duplicateSlug: "Этот slug уже используется.",
    duplicateSku: "Этот SKU уже используется.",
    saveConflict: "Не удалось сохранить товар из-за дублирующегося значения.",
  },
} as const;

export type FormFieldErrors = {
  slug?: string;
  price?: string;
  originalPrice?: string;
  sku?: string;
  title?: string;
  cost?: string;
  category?: string;
};

export interface ImageItem { url: string; alt_text: string }
export interface SpecRow { key: string; value: string }
