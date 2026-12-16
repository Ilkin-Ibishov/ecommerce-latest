import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import imageCompression from "browser-image-compression";
import { ImageIcon, Loader2, Upload, X } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";

const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

interface Props {
  value: string;
  onChange: (url: string) => void;
  canUpload: boolean;
  disabled?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
  sizeWarning: { width: number; height: number } | null;
}

async function prepareUploadFile(file: File): Promise<File> {
  try {
    const compressed = await imageCompression(file, {
      maxSizeMB: 1,
      maxWidthOrHeight: 1200,
      useWebWorker: true,
      fileType: "image/webp",
      initialQuality: 0.85,
    });
    const baseName = file.name.replace(/\.[^.]+$/, "") || "category";
    return new File([compressed], `${baseName}.webp`, { type: "image/webp" });
  } catch {
    return file;
  }
}

function uploadErrorKey(err: unknown): string {
  const status = err instanceof ApiError
    ? err.status
    : typeof (err as { status?: unknown } | null)?.status === "number"
      ? (err as { status: number }).status
      : null;
  if (status === 413) return "Admin.Categories.imageTooLarge";
  if (status === 415) return "Admin.Categories.invalidImageType";
  return "Admin.Categories.uploadFailed";
}

/** Category image field: square preview, file upload to `/admin/upload`, and link input. */
export function CategoryImageField({ value, onChange, canUpload, disabled, onUploadingChange, sizeWarning }: Props) {
  const { t } = useI18n();
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      uploadSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    setImgFailed(false);
  }, [value]);

  const trimmed = value.trim();
  const canRenderPreview = !imgFailed && (/^https?:\/\//i.test(trimmed) || /^\/[^/]/.test(trimmed));

  const setBusy = (next: boolean) => {
    if (!mountedRef.current) return;
    setUploading(next);
    onUploadingChange?.(next);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.type && !ACCEPTED_TYPES.has(file.type)) {
      setUploadError(t("Admin.Categories.invalidImageType"));
      return;
    }

    const seq = ++uploadSeqRef.current;
    setUploadError(null);
    setBusy(true);

    try {
      const payload = await prepareUploadFile(file);
      if (seq !== uploadSeqRef.current) return;

      if (payload.size > MAX_UPLOAD_BYTES) {
        setUploadError(t("Admin.Categories.imageTooLarge"));
        return;
      }

      const fd = new FormData();
      fd.append("file", payload);
      const data = await adminJson<{ url: string }>(apiUrl("/admin/upload"), { method: "POST", body: fd });
      if (seq !== uploadSeqRef.current) return;
      onChange(data.url);
    } catch (err) {
      if (seq !== uploadSeqRef.current) return;
      setUploadError(t(uploadErrorKey(err)));
    } finally {
      if (seq === uploadSeqRef.current) setBusy(false);
    }
  };

  const handleUrlChange = (next: string) => {
    uploadSeqRef.current += 1;
    setBusy(false);
    setUploadError(null);
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="block text-xs text-muted-foreground">{t("Admin.Categories.labelIconUrl")}</label>
      <div className="flex items-start gap-3">
        <div className="size-20 shrink-0 overflow-hidden rounded-xl border border-border bg-muted flex items-center justify-center">
          {canRenderPreview ? (
            <img src={trimmed} alt="" onError={() => setImgFailed(true)} className="size-full object-cover" />
          ) : (
            <ImageIcon size={20} aria-hidden="true" className="text-muted-foreground/40" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          {canUpload && (
            <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading || disabled}
              className={cn(dButtonVariants({ variant: "outline" }), "w-full")}>
              {uploading
                ? <><Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> {t("Admin.Categories.uploading")}</>
                : <><Upload size={14} aria-hidden="true" /> {t("Admin.Categories.uploadImage")}</>}
            </button>
          )}
          <div className="flex items-center gap-1.5">
            <input id={inputId} type="text" value={value} onChange={(e) => handleUrlChange(e.target.value)}
              placeholder={t("Admin.Categories.placeholderIconUrl")} autoCorrect="off" autoCapitalize="none" spellCheck={false}
              className={cn(controlVariantsD(), "flex-1")} />
            {trimmed.length > 0 && (
              <button type="button" onClick={() => handleUrlChange("")} disabled={disabled}
                aria-label={t("Admin.Categories.removeImage")}
                className={cn(dButtonVariants({ variant: "quiet", size: "icon" }), "shrink-0")}>
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
      {canUpload && (
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/avif" className="hidden"
          onChange={handleFileChange} disabled={uploading || disabled} />
      )}
      {uploadError && <p role="alert" className="text-xs text-destructive">{uploadError}</p>}
      {sizeWarning && (
        <p className="text-xs text-warning">
          {t("Admin.Categories.imageSizeWarning").replace("{width}", String(sizeWarning.width)).replace("{height}", String(sizeWarning.height))}
        </p>
      )}
    </div>
  );
}
