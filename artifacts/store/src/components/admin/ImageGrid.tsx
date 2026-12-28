import { useState, useRef } from "react";
import { Trash2, GripVertical, AlertCircle, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { getProxyUrl } from "@/lib/image-proxy";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";

export interface ProductImage {
  id: string;
  url: string;
  alt_text?: string | null;
  sort_order: number;
  source: string;
  variant_id?: string | null;
}

export interface ImageVariantOption {
  id: string;
  label: string;
  archived?: boolean;
}

export interface ImageGridProps {
  productId: string;
  images: ProductImage[];
  variantOptions?: ImageVariantOption[];
  onReorder: () => void;
  onDelete: () => void;
}

const SOURCE_LABEL_KEYS: Record<string, string> = {
  search: "Admin.ProductImages.sourceSearch",
  barcode: "Admin.ProductImages.sourceBarcode",
  paste: "Admin.ProductImages.sourcePaste",
  upload: "Admin.ProductImages.sourceUpload",
};

const SOURCE_BADGE_STYLES: Record<string, string> = {
  search: "bg-blue-100 text-blue-700",
  barcode: "bg-green-100 text-green-700",
  paste: "bg-gray-100 text-gray-700",
  upload: "bg-purple-100 text-purple-700",
};

/**
 * Reorderable grid of current product images with drag-and-drop,
 * delete confirmation, source badges, and primary indicator.
 */
export function ImageGrid({ productId, images, variantOptions = [], onReorder, onDelete }: ImageGridProps) {
  const { t } = useI18n();
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [isReordering, setIsReordering] = useState(false);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);
  const [updatingVariantId, setUpdatingVariantId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{ open: boolean; title: string; message: string; onConfirm: () => void }>({ open: false, title: "", message: "", onConfirm: () => {} });
  const dragCounter = useRef(0);

  const sorted = [...images].sort((a, b) => a.sort_order - b.sort_order);

  async function handleReorder(newOrder: string[]) {
    setIsReordering(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/images/reorder`), {
        method: "PATCH",
        body: JSON.stringify({ image_ids: newOrder }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? `${t("Admin.ProductImages.reorderFailed")} (${res.status})`);
        return;
      }
      onReorder();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Admin.ProductImages.reorderFailed"));
    } finally {
      setIsReordering(false);
    }
  }

  async function handleAssignVariant(imageId: string, variantId: string) {
    setUpdatingVariantId(imageId);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/images/${imageId}`), {
        method: "PATCH",
        body: JSON.stringify({ variant_id: variantId || null }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? `${t("Admin.ProductImages.variantAssignFailed")} (${res.status})`);
        return;
      }
      onReorder();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Admin.ProductImages.variantAssignFailed"));
    } finally {
      setUpdatingVariantId(null);
    }
  }

  async function handleDelete(imageId: string) {
    setConfirmState({
      open: true,
      title: t("Admin.ProductImages.deleteTitle"),
      message: t("Admin.ProductImages.deleteConfirm"),
      onConfirm: async () => {
        setConfirmState((s) => ({ ...s, open: false }));
        setIsDeleting(imageId);
        setError(null);
        try {
          const res = await adminFetch(apiUrl(`/admin/products/${productId}/images/${imageId}`), {
            method: "DELETE",
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            setError(data.error ?? `${t("Admin.ProductImages.deleteFailed")} (${res.status})`);
            return;
          }
          onDelete();
        } catch (err) {
          setError(err instanceof Error ? err.message : t("Admin.ProductImages.deleteFailed"));
        } finally {
          setIsDeleting(null);
        }
      },
    });
  }

  function handleDragStart(e: React.DragEvent, imageId: string) {
    setDraggedId(imageId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", imageId);
  }

  function handleDragEnd() {
    setDraggedId(null);
    setDragOverId(null);
    dragCounter.current = 0;
  }

  function handleDragEnter(e: React.DragEvent, imageId: string) {
    e.preventDefault();
    dragCounter.current++;
    if (imageId !== draggedId) {
      setDragOverId(imageId);
    }
  }

  function handleDragLeave() {
    dragCounter.current--;
    if (dragCounter.current === 0) {
      setDragOverId(null);
    }
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }

  function handleDrop(e: React.DragEvent, targetId: string) {
    e.preventDefault();
    setDragOverId(null);
    dragCounter.current = 0;

    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      return;
    }

    // Compute new order
    const currentOrder = sorted.map((img) => img.id);
    const fromIndex = currentOrder.indexOf(draggedId);
    const toIndex = currentOrder.indexOf(targetId);

    if (fromIndex === -1 || toIndex === -1) {
      setDraggedId(null);
      return;
    }

    const newOrder = [...currentOrder];
    newOrder.splice(fromIndex, 1);
    newOrder.splice(toIndex, 0, draggedId);

    setDraggedId(null);
    handleReorder(newOrder);
  }

  function moveImage(index: number, delta: -1 | 1) {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= sorted.length) return;
    const newOrder = sorted.map((img) => img.id);
    const [moved] = newOrder.splice(index, 1);
    newOrder.splice(targetIndex, 0, moved);
    handleReorder(newOrder);
  }

  if (sorted.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground text-sm">
        {t("Admin.ProductImages.empty")}
      </div>
    );
  }

  return (
    <>
      {error && (
        <div role="alert" className="mb-3 flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      <div
        className={cn(
          "grid grid-cols-2 md:grid-cols-3 gap-3",
          isReordering && "opacity-60 pointer-events-none"
        )}
      >
        {sorted.map((image, index) => {
          const isPrimary = image.sort_order === 0;
          const isDragging = draggedId === image.id;
          const isDragOver = dragOverId === image.id;
          const badgeStyle = SOURCE_BADGE_STYLES[image.source] ?? SOURCE_BADGE_STYLES.paste;

          return (
            <div
              key={image.id}
              draggable
              onDragStart={(e) => handleDragStart(e, image.id)}
              onDragEnd={handleDragEnd}
              onDragEnter={(e) => handleDragEnter(e, image.id)}
              onDragLeave={handleDragLeave}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, image.id)}
              className={cn(
                "relative group rounded-lg border overflow-hidden bg-card transition-all",
                isDragging && "opacity-40 scale-95",
                isDragOver && "border-blue-500 border-2 ring-2 ring-blue-500/30",
                !isDragging && !isDragOver && "border-border"
              )}
            >
              {/* Image preview */}
              <div className="relative">
              <div className="aspect-square">
                <img
                  src={getProxyUrl(image.url, "thumbnail")}
                  alt={image.alt_text ?? t("Admin.ProductImages.altDefault")}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              </div>

              {/* Drag handle + keyboard reorder */}
              <div className="absolute top-1 left-1 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                <span className="bg-black/50 text-white rounded p-0.5 cursor-grab active:cursor-grabbing" aria-hidden="true">
                  <GripVertical className="w-4 h-4" />
                </span>
                {index > 0 && (
                  <button
                    type="button"
                    onClick={() => moveImage(index, -1)}
                    disabled={isReordering}
                    aria-label={t("Admin.ProductImages.moveLeft")}
                    className="bg-black/60 hover:bg-black/80 text-white rounded p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                {index < sorted.length - 1 && (
                  <button
                    type="button"
                    onClick={() => moveImage(index, 1)}
                    disabled={isReordering}
                    aria-label={t("Admin.ProductImages.moveRight")}
                    className="bg-black/60 hover:bg-black/80 text-white rounded p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Delete button */}
              <button
                type="button"
                onClick={() => handleDelete(image.id)}
                disabled={isDeleting === image.id}
                className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity bg-red-500 hover:bg-red-600 text-white rounded p-1 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={t("Admin.ProductImages.deleteAria")}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              {/* Source badge */}
              <div className={cn("absolute bottom-1 left-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full", badgeStyle)}>
                {SOURCE_LABEL_KEYS[image.source] ? t(SOURCE_LABEL_KEYS[image.source]) : image.source}
              </div>

              {/* Primary indicator */}
              {isPrimary && (
                <div className="absolute bottom-1 right-1 bg-amber-100 text-amber-800 text-[10px] font-medium px-1.5 py-0.5 rounded-full">
                  {t("Admin.ProductImages.primary")}
                </div>
              )}
              </div>
              {variantOptions.length > 0 && (
                <div className="border-t border-border bg-background p-1.5">
                  <select
                    aria-label={t("Admin.ProductImages.variantLabel")}
                    value={image.variant_id ?? ""}
                    disabled={updatingVariantId === image.id}
                    onChange={(e) => void handleAssignVariant(image.id, e.target.value)}
                    className="w-full rounded border border-border bg-background px-1.5 py-1 text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <option value="">{t("Admin.ProductImages.variantShared")}</option>
                    {image.variant_id && !variantOptions.some((o) => o.id === image.variant_id) && (
                      <option value={image.variant_id}>{t("Admin.Variants.archived")}</option>
                    )}
                    {variantOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={t("Admin.Common.delete")}
        cancelLabel={t("Admin.Common.cancel")}
        destructive={true}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
      />
    </>
  );
}
