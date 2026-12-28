import { slugFromTitle } from "@/lib/slug";
import type { useI18n } from "@/lib/i18n/context";
import { FORM_COPY, MAX_PRICE, SLUG_REGEX } from "./constants";
import type { FormFieldErrors } from "./constants";
import { validateVariantMatrix } from "./variant-matrix";
import type { ProductFormState } from "./useProductFormState";

export type Translate = ReturnType<typeof useI18n>["t"];
export type FormCopy = (typeof FORM_COPY)[keyof typeof FORM_COPY];

/** Checks the form before saving and returns the parsed values the payload is built from. */
export function validateProduct(
  form: ProductFormState,
  { productId, useMatrix, t, copy }: { productId: string | undefined; useMatrix: boolean; t: Translate; copy: FormCopy },
) {
  const { slug, translations, priceInput, originalPriceInput, matrixOptions, matrixRows, isOnSale, categoryIds, costInput, costIsFree } = form;
  // A new product with no address gets one from its name; an existing product's address is never made up.
  const typedSlug = slug.trim();
  const firstTitle = translations.find((tr) => tr.lang_code === "az" && tr.title.trim())?.title ?? translations.find((tr) => tr.title.trim())?.title ?? "";
  const trimmedSlug = typedSlug || (productId ? "" : slugFromTitle(firstTitle));
  const trimmedPrice = (useMatrix ? matrixRows[0]?.price ?? "" : priceInput).trim();
  const trimmedOrig = originalPriceInput.trim();
  const parsedPrice = Number(trimmedPrice);
  const hasOrig = trimmedOrig !== "";
  const parsedOrig = hasOrig ? Number(trimmedOrig) : null;

  const nextErrors: FormFieldErrors = {};
  let nextMatrixError: string | undefined;
  const hasTitle = translations.some((tr) => tr.title.trim());
  if (!hasTitle) {
    nextErrors.title = t("Admin.ProductForm.validationError");
  }
  if (!trimmedSlug && (productId || hasTitle)) nextErrors.slug = t("Admin.ProductForm.slugRequired");
  else if (trimmedSlug && !SLUG_REGEX.test(trimmedSlug)) nextErrors.slug = copy.invalidSlug;
  const maxText = `${MAX_PRICE.toLocaleString("en").replace(/,/g, " ")} AZN`;
  if (useMatrix) {
    nextMatrixError = validateVariantMatrix(matrixOptions, matrixRows, {
      needOption: t("Admin.Variants.matrixNeedOption"),
      invalidPrice: t("Admin.ProductForm.invalidPrice"),
      priceTooHigh: t("Admin.ProductForm.priceTooHigh").replace("{max}", maxText),
      costRequired: copy.costRequired,
      costFreeTickRequired: copy.costFreeTickRequired,
      invalidStock: t("Admin.Variants.matrixStockInvalid"),
    }, MAX_PRICE) ?? undefined;
  } else if (!trimmedPrice || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
    nextErrors.price = t("Admin.ProductForm.invalidPrice");
  } else if (parsedPrice > MAX_PRICE) {
    nextErrors.price = t("Admin.ProductForm.priceTooHigh").replace("{max}", maxText);
  }
  if (hasOrig) {
    if (parsedOrig !== null && Number.isFinite(parsedOrig) && parsedOrig > MAX_PRICE) {
      nextErrors.originalPrice = t("Admin.ProductForm.originalPriceTooHigh").replace("{max}", maxText);
    } else if (
      parsedOrig === null ||
      !Number.isFinite(parsedOrig) ||
      parsedOrig <= 0 ||
      (!nextErrors.price && parsedOrig <= parsedPrice)
    ) {
      nextErrors.originalPrice = copy.invalidOriginalPrice;
    }
  } else if (isOnSale) {
    nextErrors.originalPrice = copy.originalPriceRequiredOnSale;
  }
  // S12b: every product, new or edited, belongs to one category.
  if (categoryIds.length === 0) nextErrors.category = t("Admin.ProductForm.categoryRequired");
  // S3: a new product needs its opening cost; 0 needs the free tick.
  const parsedCost = useMatrix ? 0 : Number(costInput.trim());
  if (!productId && !useMatrix) {
    if (costInput.trim() === "" || !Number.isFinite(parsedCost) || parsedCost < 0) nextErrors.cost = copy.costRequired;
    else if (parsedCost === 0 && !costIsFree) nextErrors.cost = copy.costFreeTickRequired;
  }

  return { nextErrors, nextMatrixError, typedSlug, trimmedSlug, parsedPrice, parsedOrig, parsedCost };
}
