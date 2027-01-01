import { useState, useEffect, useCallback, useRef } from "react";
import { Barcode, Link, Upload, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { ImageGrid, type ProductImage, type ImageVariantOption } from "./ImageGrid";
import { ImageBarcodeTab } from "./ImageBarcodeTab";
import { ImagePasteTab } from "./ImagePasteTab";
import { ImageUploadTab } from "./ImageUploadTab";
import { useI18n } from "@/lib/i18n/context";

export interface ProductImagePanelProps {
  productId: string;
  variantsVersion?: number;
}

type TabId = "barcode" | "paste" | "upload";

const MAX_IMAGES = 20;

const TABS: { id: TabId; labelKey: string; icon: typeof Barcode }[] = [
  { id: "barcode", labelKey: "Admin.ProductImages.tabBarcode", icon: Barcode },
  { id: "paste", labelKey: "Admin.ProductImages.tabPaste", icon: Link },
  { id: "upload", labelKey: "Admin.ProductImages.tabUpload", icon: Upload },
];

/**
 * Main orchestrator panel for managing product images.
 *
 * - Fetches current images on mount
 * - Displays image count and remaining slots (e.g., "3/20 images")
 * - Renders ImageGrid for existing images with reorder/delete
 * - Tab navigation: Barcode, Paste, Upload
 * - Disables all image-adding controls when product has 20 images
 * - Wires tab results to POST endpoint, then refreshes
 */
export function ProductImagePanel({ productId, variantsVersion = 0 }: ProductImagePanelProps) {
  const { t } = useI18n();
  const tRef = useRef(t); // keeps fetchImages stable across provider re-renders
  tRef.current = t;
  const [images, setImages] = useState<ProductImage[]>([]);
  const [variantOptions, setVariantOptions] = useState<ImageVariantOption[]>([]);
  const [uploadVariantId, setUploadVariantId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("barcode");

  const imageCount = images.length;
  const remainingSlots = Math.max(0, MAX_IMAGES - imageCount);
  const isAtMax = imageCount >= MAX_IMAGES;
  const existingUrls = images.map((img) => img.url);

  const fetchImages = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/images`));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setLoadError(data.error ?? `${tRef.current("Admin.ProductImages.loadFailed")} (${res.status})`);
        return;
      }
      const data = await res.json();
      setImages(data.images ?? []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : tRef.current("Admin.ProductImages.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    fetchImages();
  }, [fetchImages]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await adminFetch(apiUrl(`/admin/products/${productId}/variants`));
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (cancelled) return;
        const rows = Array.isArray(json.variants) ? json.variants : [];
        const opts: ImageVariantOption[] = rows.map((v: { id: string; sku?: string | null; archived_at?: string | null; options?: Array<{ value: string }> }) => {
          const labels = Array.isArray(v.options) ? v.options.map((o) => o.value).filter(Boolean) : [];
          const base = labels.length > 0 ? labels.join(" · ") : (v.sku || v.id.slice(0, 8));
          return {
            id: v.id,
            label: v.archived_at ? `${base} (${tRef.current("Admin.Variants.archived")})` : base,
            archived: Boolean(v.archived_at),
          };
        });
        setVariantOptions(opts);
        setUploadVariantId((cur) => (cur && !opts.some((o) => o.id === cur && !o.archived) ? "" : cur));
      } catch {
        // Leave variant selector hidden if variants fail to load.
      }
    })();
    return () => { cancelled = true; };
  }, [productId, variantsVersion]);

  /**
   * Called by the Barcode tab when the admin selects images.
   * Posts each URL sequentially then refreshes the list.
   */
  async function handleImagesSelected(urls: string[]) {
    setActionError(null);
    const errors: string[] = [];
    for (const url of urls) {
      try {
        const res = await adminFetch(apiUrl(`/admin/products/${productId}/images`), {
          method: "POST",
          body: JSON.stringify({ url, source: "barcode", ...(uploadVariantId ? { variant_id: uploadVariantId } : {}) }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          errors.push(data.error ?? `${t("Admin.ProductImages.addFailed")} (${res.status})`);
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : t("Admin.ProductImages.networkAddError"));
      }
    }
    if (errors.length > 0) {
      setActionError(errors[0]);
    }
    await fetchImages();
  }

  /** Called by Paste and Upload tabs after they successfully add an image. */
  function handleImageAdded() {
    setActionError(null);
    fetchImages();
  }

  /** Called by ImageGrid after reorder or delete. */
  function handleGridChange() {
    setActionError(null);
    fetchImages();
  }

  return (
    <div className="space-y-4">
      {/* Header with image count */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">{t("Admin.ProductImages.title")}</h3>
        <span
          className={cn(
            "text-sm font-medium",
            isAtMax ? "text-brand" : "text-muted-foreground"
          )}
        >
          {t("Admin.ProductImages.count").replace("{count}", String(imageCount)).replace("{max}", String(MAX_IMAGES))}
          {isAtMax && (
            <span className="ml-1 text-xs text-amber-600">{t("Admin.ProductImages.max")}</span>
          )}
        </span>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            isAtMax ? "bg-primary" : "bg-blue-500"
          )}
          style={{ width: `${(imageCount / MAX_IMAGES) * 100}%` }}
        />
      </div>

      {/* Action error banner */}
      {actionError && (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Image grid — existing images with reorder/delete */}
      {loading ? (
        <div className="flex items-center justify-center py-8 text-muted-foreground text-sm">
          {t("Admin.ProductImages.loading")}
        </div>
      ) : loadError && images.length === 0 ? (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-3 text-sm text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              fetchImages();
            }}
            className="text-xs font-medium underline hover:no-underline shrink-0"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      ) : (
        <>
          {loadError && (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={fetchImages}
                className="text-xs font-medium underline hover:no-underline shrink-0"
              >
                {t("Admin.Common.retry")}
              </button>
            </div>
          )}
          <ImageGrid
            productId={productId}
            images={images}
            variantOptions={variantOptions}
            onReorder={handleGridChange}
            onDelete={handleGridChange}
          />
        </>
      )}

      {/* Tab navigation */}
      <div className="flex gap-1 rounded-lg bg-muted p-1">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              disabled={isAtMax}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors",
                isActive
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
                isAtMax && "opacity-50 cursor-not-allowed"
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(tab.labelKey)}</span>
            </button>
          );
        })}
      </div>

      {/* Active tab content */}
      {!isAtMax && (
        <div className="space-y-3">
          {variantOptions.some((o) => !o.archived) && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{t("Admin.ProductImages.variantLabel")}</span>
              <select
                value={uploadVariantId}
                onChange={(e) => setUploadVariantId(e.target.value)}
                className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">{t("Admin.ProductImages.variantShared")}</option>
                {variantOptions.filter((opt) => !opt.archived).map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </label>
          )}
          {activeTab === "barcode" && (
            <ImageBarcodeTab
              productId={productId}
              existingUrls={existingUrls}
              remainingSlots={remainingSlots}
              onImagesSelected={handleImagesSelected}
            />
          )}
          {activeTab === "paste" && (
            <ImagePasteTab
              productId={productId}
              existingUrls={existingUrls}
              remainingSlots={remainingSlots}
              selectedVariantId={uploadVariantId || null}
              onImageAdded={handleImageAdded}
            />
          )}
          {activeTab === "upload" && (
            <ImageUploadTab
              productId={productId}
              remainingSlots={remainingSlots}
              selectedVariantId={uploadVariantId || null}
              onImageAdded={handleImageAdded}
            />
          )}
        </div>
      )}

      {/* Max images message */}
      {isAtMax && (
        <p className="text-center text-sm text-muted-foreground py-4">
          {t("Admin.ProductImages.maxReached")}
        </p>
      )}
    </div>
  );
}
