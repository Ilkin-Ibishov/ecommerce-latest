import { useId, useState } from "react";
import { Link, useLocation } from "wouter";
import { AlertTriangle } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { AdminApiError, adminJson } from "@/lib/admin-fetch";
import { ProductImagePanel } from "@/components/admin/ProductImagePanel";
import { ProductVariantManager } from "@/components/admin/ProductVariantManager";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { useI18n } from "@/lib/i18n/context";
import { FORM_COPY, SLUG_REGEX, defaultTranslations } from "./product-form/constants";
import type { FormFieldErrors, ImageItem, SpecRow } from "./product-form/constants";
import { BasicInfoSection } from "./product-form/BasicInfoSection";
import { TranslationsSection, SpecsSection, CategoriesSection } from "./product-form/FormSections";
import { NewProductImages } from "./product-form/NewProductImages";
import { useBrandSuggestions } from "./product-form/useBrandSuggestions";
import { useProductLoader } from "./product-form/useProductLoader";

export default function ProductFormPage({ productId }: { productId?: string }) {
  const { t, locale } = useI18n();
  const { role: adminRole } = useAdminRole();
  const copy = FORM_COPY[locale as keyof typeof FORM_COPY] ?? FORM_COPY.en;
  const formIdPrefix = useId();
  const [, navigate] = useLocation();
  const [activeLang, setActiveLang] = useState("az");
  const [sku, setSku] = useState("");
  const [slug, setSlug] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [originalPriceInput, setOriginalPriceInput] = useState("");
  const [brand, setBrand] = useState("");
  const [stock, setStock] = useState(0);
  const [costInput, setCostInput] = useState("");
  const [costIsFree, setCostIsFree] = useState(false);
  const [sortOrder, setSortOrder] = useState(0);
  const [isFeatured, setIsFeatured] = useState(false);
  const [isOnSale, setIsOnSale] = useState(false);
  const [isDeal, setIsDeal] = useState(false);
  const [translations, setTranslations] = useState(defaultTranslations);
  const [images, setImages] = useState<ImageItem[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [allCategories, setAllCategories] = useState<any[]>([]);
  const [specs, setSpecs] = useState<SpecRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});
  const [loadingProduct, setLoadingProduct] = useState(!!productId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(() =>
    productId
      ? null
      : JSON.stringify({
          sku: "",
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
        }),
  );

  const currentSnapshot = JSON.stringify({
    sku,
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
    setAllCategories, setLoadError, setLoadingProduct, setSku, setSlug, setPriceInput,
    setOriginalPriceInput, setBrand, setStock, setSortOrder, setIsFeatured, setIsOnSale,
    setIsDeal, setTranslations, setImages, setCategoryIds, setSpecs, setInitialSnapshot,
  });

  const setTranslationField = (lang: string, field: "title" | "description", value: string) => {
    setTranslations((prev) => prev.map((t) => t.lang_code === lang ? { ...t, [field]: value } : t));
  };

  const addSpec = () => setSpecs((prev) => [...prev, { key: "", value: "" }]);
  const removeSpec = (i: number) => setSpecs((prev) => prev.filter((_, idx) => idx !== i));
  const setSpecField = (i: number, field: "key" | "value", val: string) =>
    setSpecs((prev) => prev.map((s, idx) => idx === i ? { ...s, [field]: val } : s));

  const handleSave = async () => {
    const trimmedSlug = slug.trim();
    const trimmedPrice = priceInput.trim();
    const trimmedOrig = originalPriceInput.trim();
    const parsedPrice = Number(trimmedPrice);
    const hasOrig = trimmedOrig !== "";
    const parsedOrig = hasOrig ? Number(trimmedOrig) : null;

    const nextErrors: FormFieldErrors = {};
    if (!trimmedSlug || !SLUG_REGEX.test(trimmedSlug)) {
      nextErrors.slug = copy.invalidSlug;
    }
    if (!trimmedPrice || !Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > 9999999) {
      nextErrors.price = t("Admin.ProductForm.invalidPrice");
    }
    if (hasOrig) {
      if (
        parsedOrig === null ||
        !Number.isFinite(parsedOrig) ||
        parsedOrig <= 0 ||
        parsedOrig > 9999999 ||
        (!nextErrors.price && parsedOrig <= parsedPrice)
      ) {
        nextErrors.originalPrice = copy.invalidOriginalPrice;
      }
    } else if (isOnSale) {
      nextErrors.originalPrice = copy.originalPriceRequiredOnSale;
    }
    if (!translations.some((tr) => tr.title.trim())) {
      nextErrors.title = t("Admin.ProductForm.validationError");
    }
    // S12b: every product, new or edited, belongs to one category.
    if (categoryIds.length === 0) nextErrors.category = t("Admin.ProductForm.categoryRequired");
    // S3: a new product needs its opening cost; 0 needs the free tick.
    const parsedCost = Number(costInput.trim());
    if (!productId) {
      if (costInput.trim() === "" || !Number.isFinite(parsedCost) || parsedCost < 0) nextErrors.cost = copy.costRequired;
      else if (parsedCost === 0 && !costIsFree) nextErrors.cost = copy.costFreeTickRequired;
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setError(Object.values(nextErrors)[0] ?? t("Admin.ProductForm.validationError"));
      const firstKey = (["slug", "price", "originalPrice", "cost", "title", "category"] as const).find((k) => nextErrors[k]);
      if (firstKey) {
        document.getElementById(`${formIdPrefix}-${firstKey}`)?.focus();
      }
      return;
    }

    setFieldErrors({});
    setSaving(true);
    setError("");
    const body: Record<string, unknown> = {
      sku: sku.trim() || null,
      slug: trimmedSlug,
      price: parsedPrice,
      sort_order: sortOrder,
      is_featured: isFeatured, is_on_sale: isOnSale, is_deal_of_day: isDeal,
      brand: brand.trim() || null,
      original_price: parsedOrig,
      translations: translations.filter((tr) => tr.title.trim()),
      ...(!productId ? { stock, images, cost_price: parsedCost, ...(costIsFree ? { cost_is_free: true } : {}) } : {}),
      category_ids: categoryIds,
      specs: specs.filter((s) => s.key.trim() && s.value.trim()).map((s, i) => ({
        spec_key: s.key.trim(), spec_value: s.value.trim(), sort_order: i,
      })),
    };
    try {
      const url = productId ? apiUrl(`/admin/products/${productId}`) : apiUrl("/admin/products");
      const method = productId ? "PATCH" : "POST";
      await adminJson<{ id?: string; success?: boolean }>(url, { method, body: JSON.stringify(body) });
      navigate("/admin/products");
    } catch (err: unknown) {
      const apiCode = err instanceof AdminApiError ? err.code : undefined;
      const rawMessage = err instanceof Error ? err.message : t("Admin.Common.error");
      if (apiCode === "products_slug_key" || /products_slug_key|slug is already in use/i.test(rawMessage)) {
        setFieldErrors({ slug: copy.duplicateSlug });
        setError(copy.duplicateSlug);
      } else if (
        apiCode === "products_sku_key" ||
        /products_sku_key|product_variants_sku_key|sku is already in use/i.test(rawMessage)
      ) {
        setFieldErrors({ sku: copy.duplicateSku });
        setError(copy.duplicateSku);
      } else if (/duplicate key|violates|constraint|^conflict$/i.test(rawMessage)) {
        setError(copy.saveConflict);
      } else {
        setError(rawMessage);
      }
      setSaving(false);
    }
  };

  if (loadingProduct) return <div className="text-muted-foreground">{t("Admin.Common.loading")}</div>;

  if (loadError) return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center gap-4">
        <Link href="/admin/products" className="text-muted-foreground hover:text-foreground text-sm">{t("Admin.ProductForm.backToProducts")}</Link>
        <h1 className="text-2xl font-bold">{t("Admin.ProductForm.editProduct")}</h1>
      </div>
      <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 flex items-center gap-3">
        <AlertTriangle className="text-red-400 shrink-0" size={20} />
        <div className="flex-1">
          <p className="font-medium text-red-400">{t("Admin.ProductForm.loadError")}</p>
          <p className="text-sm text-muted-foreground">{loadError}</p>
        </div>
        <button onClick={() => { setLoadError(null); setLoadingProduct(true); setRetryCount(c => c + 1); }}
          className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-400 text-sm hover:bg-red-500/30 transition">
          {t("Admin.Common.retry")}
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center gap-4">
        <Link href="/admin/products" className="text-muted-foreground hover:text-foreground text-sm transition">{t("Admin.ProductForm.backToProducts")}</Link>
        <h1 className="text-2xl font-bold">{productId ? t("Admin.ProductForm.editProduct") : t("Admin.ProductForm.newProduct")}</h1>
      </div>

      {error && <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg">{error}</div>}

      <BasicInfoSection
        formIdPrefix={formIdPrefix} productId={productId} copy={copy} fieldErrors={fieldErrors}
        clearFieldError={(key) => setFieldErrors((fe) => ({ ...fe, [key]: undefined }))}
        sku={sku} setSku={setSku} slug={slug} setSlug={setSlug}
        priceInput={priceInput} setPriceInput={setPriceInput}
        originalPriceInput={originalPriceInput} setOriginalPriceInput={setOriginalPriceInput}
        brand={brand} setBrand={setBrand} brandSuggestions={brandSuggestions}
        stock={stock} setStock={setStock} sortOrder={sortOrder} setSortOrder={setSortOrder}
        costInput={costInput} setCostInput={setCostInput} costIsFree={costIsFree} setCostIsFree={setCostIsFree}
        isFeatured={isFeatured} setIsFeatured={setIsFeatured}
        isOnSale={isOnSale} setIsOnSale={setIsOnSale} isDeal={isDeal} setIsDeal={setIsDeal}
      />

      <TranslationsSection
        formIdPrefix={formIdPrefix} activeLang={activeLang} setActiveLang={setActiveLang}
        translations={translations} setTranslationField={setTranslationField} fieldErrors={fieldErrors}
        clearTitleError={() => setFieldErrors((fe) => ({ ...fe, title: undefined }))}
      />

      {/* Technical Specs */}
      <SpecsSection specs={specs} addSpec={addSpec} removeSpec={removeSpec} setSpecField={setSpecField} />

      {productId && (
        <ProductVariantManager productId={productId} userRole={adminRole ?? undefined} />
      )}

      {productId ? (
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <ProductImagePanel productId={productId} />
        </div>
      ) : (
        <NewProductImages images={images} setImages={setImages} setError={setError} />
      )}

      <CategoriesSection allCategories={allCategories} categoryIds={categoryIds} setCategoryIds={setCategoryIds}
        formIdPrefix={formIdPrefix} error={fieldErrors.category} />

      <div className="flex gap-3">
        <button onClick={handleSave} disabled={saving}
          className="px-6 py-2.5 bg-primary text-primary-foreground rounded-lg font-medium hover:bg-primary/90 transition disabled:opacity-50">
          {saving ? t("Admin.Common.saving") : t("Admin.ProductForm.saveProduct")}
        </button>
        <Link href="/admin/products" className="px-6 py-2.5 bg-muted/50 text-muted-foreground rounded-lg hover:bg-muted transition text-sm">
          {t("Admin.Common.cancel")}
        </Link>
      </div>
      <ConfirmDialog {...unsavedDialogProps} />
    </div>
  );
}
