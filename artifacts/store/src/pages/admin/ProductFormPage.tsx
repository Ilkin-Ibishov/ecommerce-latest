import { useEffect, useId, useRef, useState } from "react";
import { useLocation } from "wouter";
import { apiUrl } from "@/lib/api";
import { AdminApiError, adminJson } from "@/lib/admin-fetch";
import { ProductImagePanel } from "@/components/admin/ProductImagePanel";
import { ProductVariantManager } from "@/components/admin/ProductVariantManager";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { getStoreId } from "@/lib/store-context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { useI18n } from "@/lib/i18n/context";
import { slugFromTitle } from "@/lib/slug";
import { FORM_COPY, MAX_PRICE, SLUG_REGEX, defaultTranslations } from "./product-form/constants";
import type { FormFieldErrors, ImageItem, SpecRow } from "./product-form/constants";
import {
  clearProductDraft,
  draftStorageKey,
  emptyProductDraft,
  readProductDraft,
  writeProductDraft,
  type ProductDraft,
} from "./product-form/product-draft";
import { PricePanel } from "./product-form/PricePanel";
import { IdentityPanel } from "./product-form/IdentityPanel";
import { SaveBar } from "./product-form/SaveBar";
import { ProductFormSkeleton } from "./product-form/ProductFormSkeleton";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { TranslationsSection, SpecsSection, CategoriesSection } from "./product-form/FormSections";
import { NewProductImages } from "./product-form/NewProductImages";
import { ProductBarcodePanel } from "./product-form/ProductBarcodePanel";
import { ProductVariantMatrixSection } from "./product-form/ProductVariantMatrixSection";
import {
  buildVariantMatrix,
  createMatrixOption,
  toMatrixApiPayload,
  validateVariantMatrix,
  type MatrixOptionDraft,
  type MatrixRowDraft,
} from "./product-form/variant-matrix";
import { StatusPanel } from "./product-form/StatusPanel";
import type { ProductStatus } from "./products/product-status";
import { useBrandSuggestions } from "./product-form/useBrandSuggestions";
import { useProductLoader } from "./product-form/useProductLoader";

import { dButtonVariants } from "@/components/ui/button";
export default function ProductFormPage({ productId }: { productId?: string }) {
  const { t, locale } = useI18n();
  const { userId: adminUserId, can, allows } = useAdminRole();
  // #541: the form opens with products.view; saving, images and barcodes need products.manage.
  const canManage = can("products.manage");
  const canCreateMatrix = !productId && allows("products.manage+money.view");
  const storeId = getStoreId();
  const [draftRestored, setDraftRestored] = useState(false);
  const restoredForRef = useRef<string | null>(null);
  const copy = FORM_COPY[locale as keyof typeof FORM_COPY] ?? FORM_COPY.en;
  const formIdPrefix = useId();
  const [, navigate] = useLocation();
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
  const [variantsVersion, setVariantsVersion] = useState(0);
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});
  const [loadingProduct, setLoadingProduct] = useState(!!productId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(() =>
    productId
      ? null
      : JSON.stringify({
          sku: "",
          barcode: "",
          slug: "",
          priceInput: "",
          originalPriceInput: "",
          brand: "",
          stock: 0,
          costInput: "",
          costIsFree: false,
          sortOrder: 0,
          isFeatured: false,
          isOnSale: false,
          isDeal: false,
          translations: defaultTranslations,
          images: [],
          categoryIds: [],
          specs: [],
          matrixEnabled: false,
          matrixOptions: [],
          matrixRows: [],
        }),
  );

  const currentSnapshot = JSON.stringify({
    sku,
    barcode,
    slug,
    priceInput,
    originalPriceInput,
    brand,
    stock,
    ...(productId ? {} : { costInput, costIsFree }),
    sortOrder,
    isFeatured,
    isOnSale,
    isDeal,
    translations,
    images,
    categoryIds,
    specs,
    ...(productId ? {} : {
      matrixEnabled,
      matrixOptions: matrixOptions.map(({ name, rawValues }) => ({ name, rawValues })),
      matrixRows,
    }),
  });
  const dirty =
    !loadingProduct &&
    !loadError &&
    !saving &&
    initialSnapshot !== null &&
    currentSnapshot !== initialSnapshot;
  const { dialogProps: unsavedDialogProps } = useUnsavedChanges(dirty);

  const brandSuggestions = useBrandSuggestions();
  useProductLoader(productId, retryCount, {
    setAllCategories, setLoadError, setNotFound, setLoadingProduct, setSku, setBarcode, setBarcodeSource, setInitialBarcode, setSlug, setPriceInput,
    setOriginalPriceInput, setBrand, setStock, setSortOrder, setIsFeatured, setIsOnSale,
    setIsDeal, setTranslations, setImages, setCategoryIds, setSpecs, setInitialSnapshot, setStatus,
  });

  const applyDraft = (draft: ProductDraft) => {
    setSku(draft.sku);
    setBarcode(draft.barcode ?? "");
    setBarcodeSource(draft.barcodeSource === "internal" ? "internal" : "manufacturer");
    setSlug(draft.slug);
    setPriceInput(draft.priceInput);
    setOriginalPriceInput(draft.originalPriceInput);
    setBrand(draft.brand);
    setStock(draft.stock);
    setCostInput(draft.costInput);
    setCostIsFree(draft.costIsFree);
    setSortOrder(draft.sortOrder);
    setIsFeatured(draft.isFeatured);
    setIsOnSale(draft.isOnSale);
    setIsDeal(draft.isDeal);
    setTranslations(draft.translations);
    setImages(draft.images);
    setCategoryIds(draft.categoryIds);
    setSpecs(draft.specs);
    setMatrixEnabled(Boolean(draft.matrixEnabled));
    setMatrixOptions(draft.matrixOptions?.length ? draft.matrixOptions : [createMatrixOption()]);
    setMatrixRows(draft.matrixRows ?? []);
  };

  useEffect(() => {
    if (productId || !adminUserId) return;
    const key = draftStorageKey(storeId, adminUserId);
    if (restoredForRef.current === key) return;
    restoredForRef.current = key;
    const saved = readProductDraft(storeId, adminUserId);
    if (saved) {
      applyDraft(saved);
      setDraftRestored(true);
    }
  }, [productId, storeId, adminUserId]);

  useEffect(() => {
    if (productId || !adminUserId) return;
    const key = draftStorageKey(storeId, adminUserId);
    if (restoredForRef.current !== key) return;
    writeProductDraft(storeId, adminUserId, {
      sku,
      ...(barcode.trim() ? { barcode, barcodeSource } : {}),
      slug, priceInput, originalPriceInput, brand, stock, costInput, costIsFree,
      sortOrder, isFeatured, isOnSale, isDeal, translations, images, categoryIds, specs,
      matrixEnabled, matrixOptions, matrixRows,
    });
  }, [
    productId, storeId, adminUserId,
    sku, barcode, barcodeSource, slug, priceInput, originalPriceInput, brand, stock, costInput, costIsFree,
    sortOrder, isFeatured, isOnSale, isDeal, translations, images, categoryIds, specs,
    matrixEnabled, matrixOptions, matrixRows,
  ]);

  const handleDiscardDraft = () => {
    if (adminUserId) clearProductDraft(storeId, adminUserId);
    applyDraft(emptyProductDraft());
    setMatrixTruncated(false);
    setMatrixError(undefined);
    setFieldErrors({});
    setError("");
    setDraftRestored(false);
  };

  const clearFieldError = (key: keyof FormFieldErrors) => setFieldErrors((fe) => ({ ...fe, [key]: undefined }));

  const setTranslationField = (lang: string, field: "title" | "description", value: string) => {
    setTranslations((prev) => prev.map((t) => t.lang_code === lang ? { ...t, [field]: value } : t));
  };

  const addSpec = () => setSpecs((prev) => [...prev, { key: "", value: "" }]);
  const removeSpec = (i: number) => setSpecs((prev) => prev.filter((_, idx) => idx !== i));
  const setSpecField = (i: number, field: "key" | "value", val: string) =>
    setSpecs((prev) => prev.map((s, idx) => idx === i ? { ...s, [field]: val } : s));

  // H-6: compute matrix rows directly in event handlers (no stale-closure useEffect).
  const rebuildMatrix = (nextOptions: MatrixOptionDraft[]) => {
    setMatrixOptions(nextOptions);
    setMatrixError(undefined);
    setMatrixRows((prev) => {
      const { rows, truncated } = buildVariantMatrix(nextOptions, prev, {
        price: priceInput.trim(),
        cost: costInput.trim(),
        costIsFree,
      });
      setMatrixTruncated(truncated);
      return rows;
    });
  };

  const handleMatrixToggle = (on: boolean) => {
    setMatrixEnabled(on);
    setMatrixError(undefined);
    if (on) {
      rebuildMatrix(matrixOptions);
    }
  };

  const handleSave = async () => {
    // A new product with no address gets one from its name; an existing product's address is never made up.
    const typedSlug = slug.trim();
    const firstTitle = translations.find((tr) => tr.lang_code === "az" && tr.title.trim())?.title ?? translations.find((tr) => tr.title.trim())?.title ?? "";
    const trimmedSlug = typedSlug || (productId ? "" : slugFromTitle(firstTitle));
    const useMatrix = canCreateMatrix && matrixEnabled;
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

    if (Object.keys(nextErrors).length > 0 || nextMatrixError) {
      setFieldErrors(nextErrors);
      setMatrixError(nextMatrixError);
      setError(nextMatrixError ?? Object.values(nextErrors)[0] ?? t("Admin.ProductForm.validationError"));
      const firstKey = (["title", "slug", "price", "originalPrice", "cost", "category"] as const).find((k) => nextErrors[k]);
      if (firstKey) {
        document.getElementById(`${formIdPrefix}-${firstKey}`)?.focus();
      } else if (nextMatrixError) {
        document.getElementById("variant-matrix-error")?.focus();
      }
      return;
    }

    if (trimmedSlug !== typedSlug) setSlug(trimmedSlug); // show the made-up address, so a "taken" answer says what to change
    setFieldErrors({});
    setMatrixError(undefined);
    setSaving(true);
    setError("");
    const matrixPayload = useMatrix ? toMatrixApiPayload(matrixOptions, matrixRows) : null;
    const firstMatrixVar = matrixPayload?.variants[0] ?? null;
    const body: Record<string, unknown> = {
      sku: (firstMatrixVar ? firstMatrixVar.sku : sku.trim()) || null,
      ...(!productId || barcode !== initialBarcode
        ? { barcode: (firstMatrixVar ? firstMatrixVar.barcode : barcode.trim()) || null, barcode_source: barcodeSource }
        : {}),
      slug: trimmedSlug,
      price: firstMatrixVar ? firstMatrixVar.price : parsedPrice,
      sort_order: sortOrder,
      is_featured: isFeatured, is_on_sale: isOnSale, is_deal_of_day: isDeal,
      brand: brand.trim() || null,
      original_price: parsedOrig,
      translations: translations.filter((tr) => tr.title.trim()),
      ...(!productId
        ? {
            stock: firstMatrixVar ? firstMatrixVar.stock : stock,
            images,
            cost_price: firstMatrixVar ? firstMatrixVar.cost_price : parsedCost,
            ...((firstMatrixVar ? firstMatrixVar.cost_is_free : costIsFree) ? { cost_is_free: true } : {}),
            ...(matrixPayload ? matrixPayload : {}),
          }
        : {}),
      category_ids: categoryIds,
      specs: specs.filter((s) => s.key.trim() && s.value.trim()).map((s, i) => ({
        spec_key: s.key.trim(), spec_value: s.value.trim(), sort_order: i,
      })),
    };
    try {
      const url = productId ? apiUrl(`/admin/products/${productId}`) : apiUrl("/admin/products");
      const method = productId ? "PATCH" : "POST";
      await adminJson<{ id?: string; success?: boolean }>(url, { method, body: JSON.stringify(body) });
      if (!productId && adminUserId) clearProductDraft(storeId, adminUserId);
      navigate("/admin/products");
    } catch (err: unknown) {
      const apiCode = err instanceof AdminApiError ? err.code : undefined;
      const rawMessage = err instanceof Error ? err.message : t("Admin.Common.error");
      if (apiCode === "products_slug_key" || /products_slug_key|slug is already in use/i.test(rawMessage)) {
        setFieldErrors({ slug: copy.duplicateSlug });
        setError(copy.duplicateSlug);
      } else if (apiCode === "variant_option_combo_exists") {
        setMatrixError(t("Admin.Variants.optionComboExists"));
        setError(t("Admin.Variants.optionComboExists"));
      } else if (
        apiCode === "products_sku_key" ||
        apiCode === "duplicate_sku" ||
        /products_sku_key|product_variants_sku_key|sku is already in use/i.test(rawMessage)
      ) {
        if (useMatrix) setMatrixError(copy.duplicateSku);
        else setFieldErrors({ sku: copy.duplicateSku });
        setError(copy.duplicateSku);
      } else if (
        apiCode === "variant_barcodes_store_barcode_key" ||
        apiCode === "duplicate_barcode" ||
        /uq_variant_barcodes_store_barcode|barcode is already assigned/i.test(rawMessage)
      ) {
        if (useMatrix) setMatrixError(copy.duplicateBarcode);
        else setFieldErrors({ barcode: copy.duplicateBarcode });
        setError(copy.duplicateBarcode);
      } else if (apiCode === "cost_free_tick_required") {
        if (useMatrix) setMatrixError(copy.costFreeTickRequired);
        setError(copy.costFreeTickRequired);
      } else if (apiCode === "invalid_price") {
        if (useMatrix) setMatrixError(t("Admin.ProductForm.invalidPrice"));
        setError(t("Admin.ProductForm.invalidPrice"));
      } else if (/duplicate key|violates|constraint|^conflict$/i.test(rawMessage)) {
        setError(copy.saveConflict);
      } else {
        setError(rawMessage);
      }
      setSaving(false);
    }
  };

  if (loadingProduct) return <ProductFormSkeleton />;

  if (notFound) return (
    <div className="max-w-3xl space-y-4">
      <AdminPageHeader
        title={t("Admin.ProductForm.notFound")}
        back={{ href: "/admin/products", label: t("Admin.ProductForm.backToProducts") }}
      />
      <p className="text-muted-foreground">{t("Admin.ProductForm.notFoundHint")}</p>
    </div>
  );

  if (loadError) return (
    <div className="max-w-3xl space-y-6">
      <AdminPageHeader
        title={t("Admin.ProductForm.editProduct")}
        back={{ href: "/admin/products", label: t("Admin.ProductForm.backToProducts") }}
      />
      <Notice tone="danger"
        action={
          <button type="button" onClick={() => { setLoadError(null); setLoadingProduct(true); setRetryCount(c => c + 1); }} className={dButtonVariants({ variant: "outline" })}>
            {t("Admin.Common.retry")}
          </button>
        }
      >
        <p className="font-medium">{t("Admin.ProductForm.loadError")}</p>
      </Notice>
    </div>
  );

  const pageTitle = productId
    ? (translations.find((tr) => tr.lang_code === locale)?.title.trim() || translations.find((tr) => tr.title.trim())?.title || t("Admin.ProductForm.editProduct"))
    : t("Admin.ProductForm.newProduct");

  return (
    <div className="flex flex-col gap-6">
      {canManage && <SaveBar
        title={pageTitle}
        dirty={dirty}
        saving={saving}
        isNew={!productId}
        onSave={handleSave}
        backHref="/admin/products"
        backLabel={t("Admin.ProductForm.backToProducts")}
      />}
      <AdminPageHeader
        className={canManage ? "lg:hidden" : undefined}
        title={pageTitle}
        back={{ href: "/admin/products", label: t("Admin.ProductForm.backToProducts") }}
      />

      {draftRestored && !productId && (
        <Notice
          tone="info"
          action={
            <button
              type="button"
              onClick={handleDiscardDraft}
              className={dButtonVariants({ variant: "outline", size: "sm" })}
            >
              {t("Admin.ProductForm.discardDraft")}
            </button>
          }
        >
          {t("Admin.ProductForm.draftRestored")}
        </Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)] lg:gap-8 xl:gap-10">
        <div className="min-w-0 space-y-6">
          <ProductBarcodePanel
            productId={productId}
            barcode={barcode}
            barcodeSource={barcodeSource}
            error={fieldErrors.barcode}
            productTitle={translations.find((tr) => tr.lang_code === locale)?.title.trim() || translations.find((tr) => tr.title.trim())?.title || ""}
            productPrice={Number(priceInput) || 0}
            productSku={sku}
            hasUserEdits={Boolean(
              translations.some((tr) => tr.title.trim() || tr.description.trim()) ||
              brand.trim() || priceInput.trim() || images.length > 0 || sku.trim()
            )}
            onBarcodeChange={(val, src) => {
              setBarcode(val);
              if (src) setBarcodeSource(src);
              clearFieldError("barcode");
            }}
            onCatalogMatch={(existingId, kind) => {
              if (adminUserId) clearProductDraft(storeId, adminUserId);
              navigate(kind === "bundle" ? `/admin/gift-boxes/${existingId}` : `/admin/products/${existingId}/edit`);
            }}
            onExternalPrefill={(match) => {
              if (match.title) {
                setTranslations((prev) => {
                  const hasAnyTitle = prev.some((tr) => tr.title.trim());
                  if (hasAnyTitle) return prev;
                  return prev.map((tr) => (tr.lang_code === activeLang || tr.lang_code === "az" ? { ...tr, title: match.title } : tr));
                });
                if (!slug.trim()) {
                  const autoSlug = slugFromTitle(match.title);
                  if (autoSlug) setSlug(autoSlug);
                }
              }
              if (match.brand && !brand.trim()) {
                setBrand(match.brand);
              }
              if (match.images.length > 0) {
                setImages((prev) => {
                  const seen = new Set(prev.map((i) => i.url));
                  const next = [...prev];
                  for (const url of match.images) {
                    if (next.length >= 6) break;
                    if (!seen.has(url)) {
                      seen.add(url);
                      next.push({ url, alt_text: match.title || "" });
                    }
                  }
                  return next;
                });
              }
            }}
          />
          {productId ? (
            <Panel title={t("Admin.ProductForm.images")}>
              <ProductImagePanel productId={productId} variantsVersion={variantsVersion} />
            </Panel>
          ) : (
            <NewProductImages images={images} setImages={setImages} setError={setError} />
          )}

          <TranslationsSection
            formIdPrefix={formIdPrefix} activeLang={activeLang} setActiveLang={setActiveLang}
            translations={translations} setTranslationField={setTranslationField} fieldErrors={fieldErrors}
            clearTitleError={() => setFieldErrors((fe) => ({ ...fe, title: undefined }))}
          />

          {productId ? (
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              <ProductVariantManager
                productId={productId}
                onVariantsChanged={() => setVariantsVersion((n) => n + 1)}
                onDefaultVariantBarcodeChange={(nextCode) => {
                  setBarcode(nextCode);
                  setInitialBarcode(nextCode);
                }}
                onDefaultVariantChange={(next) => {
                  const nextBarcode = next.barcode;
                  const nextPrice = String(next.price);
                  const nextSku = next.sku ?? "";
                  const orig = Number(originalPriceInput);
                  const clearSale = originalPriceInput.trim() !== "" && Number.isFinite(orig) && orig <= next.price;
                  setBarcode(nextBarcode);
                  setInitialBarcode(nextBarcode);
                  setPriceInput(nextPrice);
                  setSku(nextSku);
                  if (clearSale) {
                    setOriginalPriceInput("");
                    if (isOnSale) setIsOnSale(false);
                  }
                  // M1: keep baseline snapshot aligned with the already-committed default variant change.
                  setInitialSnapshot((prev) => {
                    if (!prev) return prev;
                    try {
                      const parsed = JSON.parse(prev) as Record<string, unknown>;
                      return JSON.stringify({
                        ...parsed,
                        barcode: nextBarcode,
                        priceInput: nextPrice,
                        sku: nextSku,
                        ...(clearSale ? { originalPriceInput: "", isOnSale: false } : {}),
                      });
                    } catch {
                      return prev;
                    }
                  });
                }}
              />
            </div>
          ) : canCreateMatrix ? (
            <ProductVariantMatrixSection
              enabled={matrixEnabled}
              onToggle={handleMatrixToggle}
              options={matrixOptions}
              onOptionsChange={rebuildMatrix}
              rows={matrixRows}
              onRowsChange={(next) => { setMatrixRows(next); setMatrixError(undefined); }}
              truncated={matrixTruncated}
              defaultPrice={priceInput}
              defaultCost={costInput}
              defaultCostIsFree={costIsFree}
              error={matrixError}
            />
          ) : null}

          <SpecsSection specs={specs} addSpec={addSpec} removeSpec={removeSpec} setSpecField={setSpecField} />
        </div>

        <aside className="min-w-0 space-y-6">
          {productId && canManage && <StatusPanel productId={productId} status={status} onChange={setStatus} stock={stock} />}
          <PricePanel
            formIdPrefix={formIdPrefix} productId={productId} copy={copy} fieldErrors={fieldErrors}
            clearFieldError={clearFieldError}
            priceInput={priceInput} setPriceInput={setPriceInput}
            originalPriceInput={originalPriceInput} setOriginalPriceInput={setOriginalPriceInput}
            stock={stock} setStock={setStock}
            costInput={costInput} setCostInput={setCostInput} costIsFree={costIsFree} setCostIsFree={setCostIsFree}
            isFeatured={isFeatured} setIsFeatured={setIsFeatured}
            isOnSale={isOnSale} setIsOnSale={setIsOnSale} isDeal={isDeal} setIsDeal={setIsDeal}
            matrixMode={canCreateMatrix && matrixEnabled}
            matrixFirstPrice={matrixRows[0]?.price}
          />
          <CategoriesSection allCategories={allCategories} categoryIds={categoryIds} setCategoryIds={setCategoryIds}
            formIdPrefix={formIdPrefix} error={fieldErrors.category} />
          <IdentityPanel
            formIdPrefix={formIdPrefix} fieldErrors={fieldErrors} clearFieldError={clearFieldError}
            sku={sku} setSku={setSku} slug={slug} setSlug={setSlug}
            brand={brand} setBrand={setBrand} brandSuggestions={brandSuggestions}
            sortOrder={sortOrder} setSortOrder={setSortOrder}
          />
        </aside>
      </div>
      <ConfirmDialog {...unsavedDialogProps} />
    </div>
  );
}
