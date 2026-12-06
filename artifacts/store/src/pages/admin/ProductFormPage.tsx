import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Upload, X, Plus, Trash2, GripVertical, AlertTriangle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { AdminApiError, adminFetch, adminJson } from "@/lib/admin-fetch";
import imageCompression from "browser-image-compression";
import { ProductImagePanel } from "@/components/admin/ProductImagePanel";
import { ProductVariantManager } from "@/components/admin/ProductVariantManager";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";

const LANGS = ["az", "ru", "en"];
const LANG_LABELS: Record<string, string> = { az: "Azərbaycan", ru: "Русский", en: "English" };
const defaultTranslations = LANGS.map((lang_code) => ({ lang_code, title: "", description: "" }));
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const FORM_COPY = {
  en: {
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

type FormFieldErrors = {
  slug?: string;
  price?: string;
  originalPrice?: string;
  sku?: string;
  title?: string;
};

interface ImageItem { url: string; alt_text: string }
interface SpecRow { key: string; value: string }

export default function ProductFormPage({ productId }: { productId?: string }) {
  const { t, locale } = useI18n();
  const { role: adminRole } = useAdminRole();
  const copy = FORM_COPY[locale as keyof typeof FORM_COPY] ?? FORM_COPY.en;
  const formIdPrefix = useId();
  const [, navigate] = useLocation();
  const fileRef = useRef<HTMLInputElement>(null);
  const [activeLang, setActiveLang] = useState("az");
  const [sku, setSku] = useState("");
  const [slug, setSlug] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [originalPriceInput, setOriginalPriceInput] = useState("");
  const [brand, setBrand] = useState("");
  const [brandSuggestions, setBrandSuggestions] = useState<string[]>([]);
  const [stock, setStock] = useState(0);
  const [sortOrder, setSortOrder] = useState(0);
  const [isFeatured, setIsFeatured] = useState(false);
  const [isOnSale, setIsOnSale] = useState(false);
  const [isDeal, setIsDeal] = useState(false);
  const [translations, setTranslations] = useState(defaultTranslations);
  const [images, setImages] = useState<ImageItem[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [allCategories, setAllCategories] = useState<any[]>([]);
  const [specs, setSpecs] = useState<SpecRow[]>([]);
  const [uploading, setUploading] = useState(false);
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

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await adminFetch(apiUrl("/admin/brands"));
        if (!res?.ok || !active) return;
        const rows = await res.json();
        if (!Array.isArray(rows) || !active) return;
        const names = rows
          .filter((b): b is { name: string; is_active?: boolean } =>
            typeof b === "object" && b !== null && typeof b.name === "string" && b.is_active !== false)
          .map((b) => b.name.trim())
          .filter(Boolean);
        setBrandSuggestions(Array.from(new Set(names)));
      } catch {
        // Non-blocking: free-text brand entry remains usable if brands list fails to load
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const supabase = createClient();
    supabase.from("categories").select("id, slug, category_translations(lang_code, title)").order("slug")
      .then(({ data }: any) => {
        const sorted = [...(data ?? [])].sort((a, b) => {
          const ta = a.category_translations?.find((t: any) => t.lang_code === "az")?.title ?? a.slug ?? "";
          const tb = b.category_translations?.find((t: any) => t.lang_code === "az")?.title ?? b.slug ?? "";
          return String(ta).localeCompare(String(tb));
        });
        setAllCategories(sorted);
      });

    if (productId) {
      (async () => {
        const [productRes, specsRes] = await Promise.all([
          (supabase as any).from("products")
            .select("*, product_translations(*), product_images(*), product_categories(category_id), product_variants(on_hand)")
            .eq("id", productId).single(),
          supabase.from("product_specs")
            .select("spec_key, spec_value, sort_order")
            .eq("product_id", productId)
            .order("sort_order"),
        ]);
        if (productRes.error) {
          setLoadError(productRes.error.message || "Unknown error loading product");
          setLoadingProduct(false);
          return;
        }
        const data = productRes.data;
        const loadedTranslations = data
          ? LANGS.map((lang) => ({
              lang_code: lang,
              title: data.product_translations?.find((t: any) => t.lang_code === lang)?.title ?? "",
              description: data.product_translations?.find((t: any) => t.lang_code === lang)?.description ?? "",
            }))
          : defaultTranslations;
        const loadedImages = data
          ? (data.product_images ?? []).sort((a: any, b: any) => a.sort_order - b.sort_order).map((img: any) => ({ url: img.url, alt_text: img.alt_text ?? "" }))
          : [];
        const loadedCategoryIds = data ? (data.product_categories ?? []).map((pc: any) => pc.category_id) : [];
        const loadedSpecs = specsRes.data?.length
          ? specsRes.data.map((s: any) => ({ key: s.spec_key, value: s.spec_value }))
          : [];
        if (data) {
          const variants = Array.isArray(data.product_variants) ? data.product_variants : [];
          const totalOnHand = variants.reduce(
            (sum: number, v: { on_hand?: number | string | null }) => sum + Number(v.on_hand ?? 0),
            0,
          );
          const loadedSku = data.sku ?? "";
          const loadedSlug = data.slug ?? "";
          const loadedPrice = data.price != null ? String(data.price) : "";
          const loadedOrig =
            data.original_price != null && Number(data.original_price) > 0
              ? String(data.original_price)
              : "";
          const loadedSortOrder = data.sort_order ?? 0;
          const loadedBrand = data.brand ?? "";
          setSku(loadedSku);
          setSlug(loadedSlug);
          setPriceInput(loadedPrice);
          setStock(totalOnHand);
          setSortOrder(loadedSortOrder); setIsFeatured(data.is_featured);
          setIsOnSale(data.is_on_sale); setIsDeal(data.is_deal_of_day);
          setBrand(loadedBrand);
          setOriginalPriceInput(loadedOrig);
          setTranslations(loadedTranslations);
          setImages(loadedImages);
          setCategoryIds(loadedCategoryIds);
          if (loadedSpecs.length) setSpecs(loadedSpecs);
          setInitialSnapshot(
            JSON.stringify({
              sku: loadedSku,
              slug: loadedSlug,
              priceInput: loadedPrice,
              originalPriceInput: loadedOrig,
              brand: loadedBrand,
              stock: totalOnHand,
              sortOrder: loadedSortOrder,
              isFeatured: data.is_featured,
              isOnSale: data.is_on_sale,
              isDeal: data.is_deal_of_day,
              translations: loadedTranslations,
              images: loadedImages,
              categoryIds: loadedCategoryIds,
              specs: loadedSpecs,
            }),
          );
        } else if (loadedSpecs.length) {
          setSpecs(loadedSpecs);
        }
        setLoadingProduct(false);
      })();
    }
  }, [productId, retryCount]);

  const setTranslationField = (lang: string, field: "title" | "description", value: string) => {
    setTranslations((prev) => prev.map((t) => t.lang_code === lang ? { ...t, [field]: value } : t));
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    setUploading(true); setError("");
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 1, maxWidthOrHeight: 1200, useWebWorker: true,
        fileType: "image/webp", initialQuality: 0.85,
      });
      const webpFile = new File([compressed], file.name.replace(/\.[^.]+$/, ".webp"), { type: "image/webp" });
      const fd = new FormData();
      fd.append("file", webpFile);
      const data = await adminJson<{ url: string }>(apiUrl("/admin/upload"), { method: "POST", body: fd });
      setImages((prev) => [...prev, { url: data.url, alt_text: "" }]);
    } catch (e: any) { setError(e.message); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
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

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setError(Object.values(nextErrors)[0] ?? t("Admin.ProductForm.validationError"));
      const firstKey = (["slug", "price", "originalPrice", "title"] as const).find((k) => nextErrors[k]);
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
      ...(!productId ? { stock, images } : {}),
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

  const currentT = translations.find((t) => t.lang_code === activeLang)!;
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

  const parsedPricePreview = Number(priceInput.trim());
  const parsedOriginalPreview = Number(originalPriceInput.trim());
  const showDiscountHint =
    priceInput.trim() !== "" &&
    originalPriceInput.trim() !== "" &&
    Number.isFinite(parsedPricePreview) &&
    Number.isFinite(parsedOriginalPreview) &&
    parsedPricePreview > 0 &&
    parsedOriginalPreview > parsedPricePreview;

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center gap-4">
        <Link href="/admin/products" className="text-muted-foreground hover:text-foreground text-sm transition">{t("Admin.ProductForm.backToProducts")}</Link>
        <h1 className="text-2xl font-bold">{productId ? t("Admin.ProductForm.editProduct") : t("Admin.ProductForm.newProduct")}</h1>
      </div>

      {error && <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg">{error}</div>}

      <div className="bg-card border border-border rounded-xl p-5 space-y-4">
        <h2 className="font-semibold">{t("Admin.ProductForm.basicInfo")}</h2>
        <div className="grid grid-cols-2 gap-4">
          <F id={`${formIdPrefix}-sku`} label={t("Admin.ProductForm.labelSku")} value={sku} onChange={(v) => { setSku(v); setFieldErrors((fe) => ({ ...fe, sku: undefined })); }} placeholder={t("Admin.ProductForm.placeholderSku")} error={fieldErrors.sku} />
          <F id={`${formIdPrefix}-slug`} label={t("Admin.ProductForm.labelSlug")} value={slug} onChange={(v) => { setSlug(v); setFieldErrors((fe) => ({ ...fe, slug: undefined })); }} placeholder={t("Admin.ProductForm.placeholderSlug")} error={fieldErrors.slug} />
          <DecimalField id={`${formIdPrefix}-price`} label={t("Admin.ProductForm.labelPrice")} value={priceInput} onChange={(v) => { setPriceInput(v); setFieldErrors((fe) => ({ ...fe, price: undefined })); }} error={fieldErrors.price} min={0.01} required />
          <DecimalField id={`${formIdPrefix}-originalPrice`} label={t("Admin.ProductForm.labelOriginalPrice")} value={originalPriceInput} onChange={(v) => { setOriginalPriceInput(v); setFieldErrors((fe) => ({ ...fe, originalPrice: undefined })); }} placeholder={t("Admin.ProductForm.placeholderOriginalPrice")} error={fieldErrors.originalPrice} />
          <div>
            <F
              id={`${formIdPrefix}-brand`}
              label={t("Admin.ProductForm.labelBrand")}
              value={brand}
              onChange={setBrand}
              placeholder={t("Admin.ProductForm.placeholderBrand")}
              list={`${formIdPrefix}-brands-list`}
            />
            <datalist id={`${formIdPrefix}-brands-list`}>
              {brandSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          {productId ? (
            <div>
              <label className="block text-sm font-medium mb-1">{t("Admin.ProductForm.labelStock")}</label>
              <div data-testid="product-stock-readonly" className="w-full px-3 py-2 rounded-lg border border-border bg-muted/40 text-sm font-medium">
                {stock}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {copy.stockManagedInInventory}{" "}
                <Link href="/admin/inventory" className="text-primary hover:underline">
                  {t("Admin.Nav.inventory")}
                </Link>
              </p>
            </div>
          ) : (
            <N label={copy.openingStock} value={stock} onChange={setStock} integer />
          )}
          <N label={t("Admin.ProductForm.labelSortOrder")} value={sortOrder} onChange={setSortOrder} integer />
        </div>
        {showDiscountHint && (
          <p className="text-xs text-green-600 font-medium">
            ✓ {t("Admin.ProductForm.discountHint").replace("{percent}", String(Math.round(((parsedOriginalPreview - parsedPricePreview) / parsedOriginalPreview) * 100)))}
          </p>
        )}
        <div className="flex gap-6">
          {([[t("Admin.ProductForm.checkFeatured"), isFeatured, setIsFeatured], [t("Admin.ProductForm.checkOnSale"), isOnSale, setIsOnSale], [t("Admin.ProductForm.checkDealOfDay"), isDeal, setIsDeal]] as const).map(([label, val, setter]: any) => (
            <label key={label as string} className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={val as boolean} onChange={(e) => setter(e.target.checked)} className="w-4 h-4" />
              {label as string}
            </label>
          ))}
        </div>
      </div>

      <div className="bg-card border border-border rounded-xl p-5 space-y-4">
        <h2 className="font-semibold">{t("Admin.ProductForm.translations")}</h2>
        <div className="flex gap-2">
          {LANGS.map((l) => (
            <button key={l} onClick={() => setActiveLang(l)}
              className={`px-3 py-1.5 rounded-lg text-sm transition ${activeLang === l ? "bg-primary text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:bg-muted"}`}>
              {LANG_LABELS[l]}
            </button>
          ))}
        </div>
        <F id={`${formIdPrefix}-title`} label={t("Admin.ProductForm.labelTitle")} value={currentT.title} onChange={(v) => { setTranslationField(activeLang, "title", v); setFieldErrors((fe) => ({ ...fe, title: undefined })); }} placeholder={t("Admin.ProductForm.placeholderTitle").replace("{lang}", activeLang)} error={fieldErrors.title} />
        <div>
          <label htmlFor={`${formIdPrefix}-desc`} className="block text-sm font-medium mb-1">{t("Admin.ProductForm.labelDescription")}</label>
          <textarea id={`${formIdPrefix}-desc`} value={currentT.description} onChange={(e) => setTranslationField(activeLang, "description", e.target.value)}
            rows={4} placeholder={t("Admin.ProductForm.placeholderDescription").replace("{lang}", activeLang)}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none" />
        </div>
      </div>

      {/* Technical Specs */}
      <div className="bg-card border border-border rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{t("Admin.ProductForm.technicalSpecs")}</h2>
          <button onClick={addSpec}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 text-primary text-sm hover:bg-primary/20 transition">
            <Plus size={14} /> {t("Admin.ProductForm.addRow")}
          </button>
        </div>
        {specs.length === 0 ? (
          <p className="text-sm text-muted-foreground italic">{t("Admin.ProductForm.emptySpecs")}</p>
        ) : (
          <div className="space-y-2">
            {specs.map((spec, i) => (
              <div key={i} className="flex items-center gap-2">
                <GripVertical size={16} className="text-muted-foreground/40 shrink-0" />
                <input
                  type="text" value={spec.key} placeholder={t("Admin.ProductForm.placeholderSpecKey")}
                  aria-label={t("Admin.ProductForm.placeholderSpecKey")}
                  onChange={(e) => setSpecField(i, "key", e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
                <input
                  type="text" value={spec.value} placeholder={t("Admin.ProductForm.placeholderSpecValue")}
                  aria-label={t("Admin.ProductForm.placeholderSpecValue")}
                  onChange={(e) => setSpecField(i, "value", e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
                <button type="button" onClick={() => removeSpec(i)} aria-label={t("Admin.Common.delete")}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition shrink-0">
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {productId && (
        <ProductVariantManager productId={productId} userRole={adminRole ?? undefined} />
      )}

      {productId ? (
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <ProductImagePanel productId={productId} />
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{t("Admin.ProductForm.images")}</h2>
            <p className="text-xs text-muted-foreground">{t("Admin.ProductForm.imageHint")}</p>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
            {images.map((img, i) => (
              <div key={i} className="relative aspect-square rounded-lg overflow-hidden border border-border bg-muted">
                <img src={img.url} alt="" className="object-cover w-full h-full" />
                <button type="button" onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                  aria-label={t("Admin.Common.delete")}
                  className="absolute top-1 right-1 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center text-xs">
                  <X size={10} aria-hidden="true" />
                </button>
              </div>
            ))}
            <button onClick={() => fileRef.current?.click()} disabled={uploading}
              className="aspect-square rounded-lg border-2 border-dashed border-border flex flex-col items-center justify-center gap-1 hover:border-primary/50 transition text-muted-foreground disabled:opacity-50">
              <Upload size={20} />
              <span className="text-xs">{uploading ? t("Admin.ProductForm.uploading") : t("Admin.ProductForm.upload")}</span>
            </button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
        </div>
      )}

      {allCategories.length > 0 && (
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <h2 className="font-semibold">{t("Admin.ProductForm.categories")}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {allCategories.map((cat) => {
              const title = getTranslatedField(cat.category_translations, locale, "title", cat.slug);
              const checked = categoryIds.includes(cat.id);
              return (
                <label key={cat.id} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={checked}
                    onChange={(e) => setCategoryIds((prev) => e.target.checked ? [...prev, cat.id] : prev.filter((id) => id !== cat.id))}
                    className="w-4 h-4" />
                  {title}
                </label>
              );
            })}
          </div>
        </div>
      )}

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

function F({ id, label, value, onChange, placeholder, error, list }: {
  id?: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; error?: string; list?: string;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errId = `${inputId}-err`;
  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-medium mb-1">{label}</label>
      <input
        id={inputId}
        type="text"
        value={value}
        list={list}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-invalid={error ? "true" : "false"}
        aria-describedby={error ? errId : undefined}
        className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
          error ? "border-destructive" : "border-border"
        }`}
      />
      {error && <p id={errId} role="alert" className="text-xs text-destructive mt-1">{error}</p>}
    </div>
  );
}

function DecimalField({ id, label, value, onChange, placeholder, error, min = 0, required = false }: {
  id?: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; error?: string; min?: number; required?: boolean;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errId = `${inputId}-err`;
  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-medium mb-1">{label}</label>
      <input
        id={inputId}
        type="number"
        min={min}
        step={0.01}
        required={required}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? "true" : "false"}
        aria-describedby={error ? errId : undefined}
        className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
          error ? "border-destructive" : "border-border"
        }`}
      />
      {error && <p id={errId} role="alert" className="text-xs text-destructive mt-1">{error}</p>}
    </div>
  );
}

function N({ label, value, onChange, integer, placeholder }: { label: string; value: number; onChange: (v: number) => void; integer?: boolean; placeholder?: string }) {
  const inputId = useId();
  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-medium mb-1">{label}</label>
      <input id={inputId} type="number" min={0} step={integer ? 1 : 0.01} value={value || ""} placeholder={placeholder}
        onChange={(e) => onChange(integer ? parseInt(e.target.value) || 0 : parseFloat(e.target.value) || 0)}
        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
    </div>
  );
}
