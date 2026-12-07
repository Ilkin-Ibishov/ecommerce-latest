import { useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import imageCompression from "browser-image-compression";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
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

  return (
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
  );
}
