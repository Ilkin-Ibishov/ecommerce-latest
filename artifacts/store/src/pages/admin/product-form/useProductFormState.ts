import { useState } from "react";
import { defaultTranslations } from "./constants";
import type { FormFieldErrors, ImageItem, SpecRow } from "./constants";
import { createMatrixOption, type MatrixOptionDraft, type MatrixRowDraft } from "./variant-matrix";
import type { ProductStatus } from "../products/product-status";

/** All of the product form's fields, their setters and the small row-level editors. */
export function useProductFormState() {
  const [activeLang, setActiveLang] = useState("az");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [barcodeSource, setBarcodeSource] = useState<"manufacturer" | "internal">("manufacturer");
  const [initialBarcode, setInitialBarcode] = useState("");
  const [slug, setSlug] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [originalPriceInput, setOriginalPriceInput] = useState("");
  const [brand, setBrand] = useState("");
  const [stock, setStock] = useState(0);
  const [costInput, setCostInput] = useState("");
  const [costIsFree, setCostIsFree] = useState(false);
  const [sortOrder, setSortOrder] = useState(0);
  const [isFeatured, setIsFeatured] = useState(false);
  const [status, setStatus] = useState<ProductStatus>("active");
  const [isOnSale, setIsOnSale] = useState(false);
  const [isDeal, setIsDeal] = useState(false);
  const [translations, setTranslations] = useState(defaultTranslations);
  const [images, setImages] = useState<ImageItem[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [allCategories, setAllCategories] = useState<any[]>([]);
  const [specs, setSpecs] = useState<SpecRow[]>([]);
  const [matrixEnabled, setMatrixEnabled] = useState(false);
  const [matrixOptions, setMatrixOptions] = useState<MatrixOptionDraft[]>(() => [createMatrixOption()]);
  const [matrixRows, setMatrixRows] = useState<MatrixRowDraft[]>([]);
  const [matrixTruncated, setMatrixTruncated] = useState(false);
  const [matrixError, setMatrixError] = useState<string | undefined>(undefined);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});

  const clearFieldError = (key: keyof FormFieldErrors) => setFieldErrors((fe) => ({ ...fe, [key]: undefined }));

  const setTranslationField = (lang: string, field: "title" | "description", value: string) => {
    setTranslations((prev) => prev.map((t) => t.lang_code === lang ? { ...t, [field]: value } : t));
  };

  const addSpec = () => setSpecs((prev) => [...prev, { key: "", value: "" }]);
  const removeSpec = (i: number) => setSpecs((prev) => prev.filter((_, idx) => idx !== i));
  const setSpecField = (i: number, field: "key" | "value", val: string) =>
    setSpecs((prev) => prev.map((s, idx) => idx === i ? { ...s, [field]: val } : s));

  return {
    activeLang, setActiveLang, sku, setSku, barcode, setBarcode, barcodeSource, setBarcodeSource,
    initialBarcode, setInitialBarcode, slug, setSlug, priceInput, setPriceInput,
    originalPriceInput, setOriginalPriceInput, brand, setBrand, stock, setStock,
    costInput, setCostInput, costIsFree, setCostIsFree, sortOrder, setSortOrder,
    isFeatured, setIsFeatured, status, setStatus, isOnSale, setIsOnSale, isDeal, setIsDeal,
    translations, setTranslations, images, setImages, categoryIds, setCategoryIds,
    allCategories, setAllCategories, specs, setSpecs, matrixEnabled, setMatrixEnabled,
    matrixOptions, setMatrixOptions, matrixRows, setMatrixRows, matrixTruncated, setMatrixTruncated,
    matrixError, setMatrixError, error, setError, fieldErrors, setFieldErrors,
    clearFieldError, setTranslationField, addSpec, removeSpec, setSpecField,
  };
}

export type ProductFormState = ReturnType<typeof useProductFormState>;
