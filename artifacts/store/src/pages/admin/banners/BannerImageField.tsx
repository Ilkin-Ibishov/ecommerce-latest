import { useId, useRef, useState } from "react";
import { ImageIcon, Upload } from "lucide-react";
import imageCompression from "browser-image-compression";
import { dButtonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

interface BannerImageFieldProps {
  imageUrl: string;
  onImageUrlChange: (url: string) => void;
  onError: (message: string) => void;
}

export function BannerImageField({ imageUrl, onImageUrlChange, onError }: BannerImageFieldProps) {
  const { t } = useI18n();
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageUrlId = useId();

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 2,
        maxWidthOrHeight: 1920,
        useWebWorker: true,
        fileType: "image/webp",
        initialQuality: 0.85,
      });
      const webpFile = new File([compressed], file.name.replace(/\.[^.]+$/, ".webp"), { type: "image/webp" });
      const fd = new FormData();
      fd.append("file", webpFile);
      const data = await adminJson<{ url: string }>(apiUrl("/admin/upload"), { method: "POST", body: fd });
      onImageUrlChange(data.url);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 413) {
        onError(t("Admin.Categories.imageTooLarge"));
      } else {
        onError(err instanceof Error ? err.message : t("Admin.Common.error"));
      }
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div>
      <label htmlFor={imageUrlId} className="block text-sm font-medium mb-2">
        {t("Admin.Banners.labelImage")}
      </label>
      <div className="flex gap-3 items-start">
        <div className="w-32 aspect-[4/3] rounded-lg overflow-hidden bg-muted border border-border shrink-0">
          {imageUrl ? (
            <img src={imageUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-muted-foreground/40">
              <ImageIcon size={20} aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="flex-1 space-y-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className={cn(dButtonVariants({ variant: "outline" }), "w-full")}
          >
            <Upload size={14} aria-hidden="true" /> {uploading ? t("Admin.Banners.uploading") : t("Admin.Banners.uploadImage")}
          </button>
          <Input
            id={imageUrlId}
            type="text"
            value={imageUrl}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => onImageUrlChange(e.target.value)}
            placeholder={t("Admin.Banners.placeholderImageUrl")}
          />
        </div>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">{t("Admin.Banners.imageRatioHint")}</p>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
    </div>
  );
}
