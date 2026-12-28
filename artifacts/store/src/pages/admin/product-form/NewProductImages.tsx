import { useRef, useState, type DragEvent } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import imageCompression from "browser-image-compression";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/ui/panel";
import type { ImageItem } from "./constants";

interface Props {
  images: ImageItem[];
  setImages: (updater: (prev: ImageItem[]) => ImageItem[]) => void;
  setError: (message: string) => void;
}

/** Image upload grid shown while creating a product (existing products use ProductImagePanel). */
export function NewProductImages({ images, setImages, setError }: Props) {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const uploadFile = async (file: File) => {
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
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 413) setError(t("Admin.Categories.imageTooLarge"));
      else setError(e instanceof Error ? e.message : t("Admin.Common.error"));
    }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    await uploadFile(file);
  };

  const onDrop = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith("image/") && !uploading) void uploadFile(file);
  };

  return (
    <Panel title={t("Admin.ProductForm.images")} description={t("Admin.ProductForm.imageHint")}>
      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
        {images.map((img, i) => (
          <div key={img.url} className={cn("group d-rise relative aspect-square overflow-hidden rounded-xl bg-muted", i === 0 && "col-span-2 row-span-2")}>
            <img src={img.url} alt="" className="size-full object-cover transition-transform duration-300 ease-d group-hover:scale-[1.03] motion-reduce:transition-none" />
            {i === 0 && (
              <span className="absolute left-2.5 top-2.5 rounded-md bg-background px-2 py-0.5 text-xs font-semibold text-foreground">
                {t("Admin.StockUi.productForm.mainImage")}
              </span>
            )}
            <button type="button" onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
              aria-label={t("Admin.Common.delete")}
              className="absolute right-1.5 top-1.5 flex size-9 items-center justify-center rounded-full bg-foreground/70 text-background opacity-100 backdrop-blur transition-opacity duration-200 hover:bg-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:opacity-0 md:group-hover:opacity-100">
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          onDragOver={(e) => { e.preventDefault(); if (!uploading) setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={cn(
            "flex aspect-square flex-col items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed p-2 text-center text-[13px] transition-[background-color,border-color,color,transform] duration-200 ease-d focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-progress",
            images.length === 0 && "col-span-3 aspect-auto min-h-40 sm:col-span-4",
            dragOver
              ? "scale-[1.01] border-foreground bg-secondary text-foreground"
              : "border-subtle bg-background text-muted-foreground hover:border-foreground/60 hover:bg-muted hover:text-foreground",
          )}
        >
          {uploading ? <Loader2 size={20} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <ImagePlus size={20} aria-hidden="true" />}
          <span className="font-medium text-foreground">{uploading ? t("Admin.ProductForm.uploading") : t("Admin.StockUi.productForm.dropTitle")}</span>
          {images.length === 0 && !uploading && <span className="text-xs text-muted-foreground">{t("Admin.StockUi.productForm.dropHint")}</span>}
        </button>
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
    </Panel>
  );
}
