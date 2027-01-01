import { useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { getProxyUrl } from "@/lib/image-proxy";
import { useI18n } from "@/lib/i18n/context";

export interface ImagePasteTabProps {
  productId: string;
  existingUrls: string[];
  remainingSlots: number;
  selectedVariantId?: string | null;
  onImageAdded: () => void;
}

/**
 * URL paste tab for the admin image panel.
 *
 * Allows an admin to paste an image URL, preview it, and add it
 * as a product image with source='paste'.
 */
export function ImagePasteTab({
  productId,
  existingUrls,
  remainingSlots,
  selectedVariantId = null,
  onImageAdded,
}: ImagePasteTabProps) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  const [previewVisible, setPreviewVisible] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const disabled = remainingSlots === 0;

  function validateUrl(value: string): string | null {
    if (!value.trim()) return null;
    if (!value.startsWith("https://")) return t("Admin.ProductImages.httpsOnly");
    if (existingUrls.includes(value)) return t("Admin.ProductImages.alreadyAdded");
    return null;
  }

  function handleUrlChange(value: string) {
    setUrl(value);
    setError("");
    setImageError(false);
    setPreviewVisible(false);

    const validationError = validateUrl(value);
    if (validationError) {
      setError(validationError);
      return;
    }

    // Show preview if URL looks valid
    if (value.startsWith("https://")) {
      setPreviewVisible(true);
    }
  }

  function handleImageLoadError() {
    setImageError(true);
    setPreviewVisible(false);
    setError(t("Admin.ProductImages.invalidImage"));
  }

  async function handleAdd() {
    const validationError = validateUrl(url);
    if (validationError) {
      setError(validationError);
      return;
    }

    if (imageError) {
      setError(t("Admin.ProductImages.invalidImage"));
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const response = await adminFetch(apiUrl(`/admin/products/${productId}/images`), {
        method: "POST",
        body: JSON.stringify({ url, source: "paste", ...(selectedVariantId ? { variant_id: selectedVariantId } : {}) }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(data.error || t("Admin.ProductImages.addFailed"));
        return;
      }

      // Success — clear input and notify parent
      setUrl("");
      setPreviewVisible(false);
      setImageError(false);
      onImageAdded();
    } catch {
      setError(t("Admin.ProductImages.networkRetry"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* URL input */}
      <div>
        <input
          type="text"
          value={url}
          onChange={(e) => handleUrlChange(e.target.value)}
          placeholder={t("Admin.ProductImages.pastePlaceholder")}
          disabled={disabled}
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50 disabled:cursor-not-allowed"
        />
      </div>

      {/* Disabled message */}
      {disabled && (
        <p className="text-sm text-muted-foreground">
          {t("Admin.ProductImages.maxReachedInline")}
        </p>
      )}

      {/* Error message */}
      {error && <p className="text-destructive text-sm">{error}</p>}

      {/* Image preview */}
      {previewVisible && !imageError && url && (
        <div className="relative aspect-video max-w-xs rounded-md border border-border overflow-hidden bg-muted">
          <img
            src={getProxyUrl(url, "thumbnail")}
            alt={t("Admin.ProductImages.preview")}
            className="w-full h-full object-contain"
            onError={handleImageLoadError}
          />
        </div>
      )}

      {/* Add button */}
      <button
        type="button"
        onClick={handleAdd}
        disabled={disabled || submitting || !url.trim() || imageError || !!error}
        className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        {submitting ? t("Admin.ProductImages.adding") : t("Admin.ProductImages.addImage")}
      </button>
    </div>
  );
}
