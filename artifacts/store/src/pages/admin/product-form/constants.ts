export const LANGS = ["az", "ru", "en"];
export const LANG_LABELS: Record<string, string> = { az: "Azərbaycan", ru: "Русский", en: "English" };
export const defaultTranslations = LANGS.map((lang_code) => ({ lang_code, title: "", description: "" }));
/** The highest price the API accepts. */
export const MAX_PRICE = 9999999;
export { SLUG_PATTERN as SLUG_REGEX } from "@/lib/slug";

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
    duplicateBarcode: "This barcode is already assigned to another product in this shop.",
    saveConflict: "Could not save product due to a duplicate value.",
  },
  az: {
    openingCost: "Alış qiyməti",
    costFree: "Pulsuz",
    costRequired: "Alış qiymətini yazın. Mal pulsuz gəlibsə, “Pulsuz” qeyd edin.",
    costFreeTickRequired: "Alış qiyməti 0-dırsa, “Pulsuz” qeyd edin.",
    openingStock: "İlk qalıq",
    stockManagedInInventory: "Variantların cəmidir. Qalığı burada dəyişin:",
    invalidSlug: "Ünvanda yalnız kiçik latın hərfi, rəqəm və defis ola bilər.",
    invalidOriginalPrice: "Köhnə qiymət satış qiymətindən böyük olmalıdır.",
    originalPriceRequiredOnSale: "Endirimdə olan məhsula köhnə qiyməti yazın.",
    duplicateSlug: "Bu ünvan artıq başqa məhsuldadır.",
    duplicateSku: "Bu kod artıq başqa məhsuldadır.",
    duplicateBarcode: "Bu barkod artıq bu mağazada başqa məhsula təyin edilib.",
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
    duplicateBarcode: "Этот штрихкод уже привязан к другому товару в этом магазине.",
    saveConflict: "Не удалось сохранить товар из-за дублирующегося значения.",
  },
} as const;

export type FormFieldErrors = {
  slug?: string;
  price?: string;
  originalPrice?: string;
  sku?: string;
  barcode?: string;
  title?: string;
  cost?: string;
  category?: string;
};

export interface ImageItem { url: string; alt_text: string }
export interface SpecRow { key: string; value: string }
