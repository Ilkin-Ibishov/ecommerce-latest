import type { ChangeEvent } from "react";
import { ImagePlus } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  inputId: string;
  label: string;
  hint: string;
  imageUrl: string | null | undefined;
  emptyText: string;
  /** Words in the drop field, e.g. "Choose an image". */
  dropText: string;
  disabled: boolean;
  /** "wide" for a logo, "square" for the small tab icon. */
  shape: "wide" | "square";
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}

/** Logo or icon picker: the current picture in a quiet frame, and a dashed drop field that opens the file picker. */
export function AssetPicker({ inputId, label, hint, imageUrl, emptyText, dropText, disabled, shape, onChange }: Props) {
  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="block text-[13px] font-medium text-foreground">{label}</label>
      <div className="flex items-center gap-4">
        <div
          className={cn(
            "flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-border bg-secondary p-2",
            shape === "wide" ? "h-20 w-40" : "size-20",
          )}
        >
          {imageUrl ? (
            <img src={imageUrl} alt={label} className={shape === "wide" ? "max-h-full max-w-full object-contain" : "size-10 object-contain"} />
          ) : (
            <span className="text-center text-xs text-subtle">{emptyText}</span>
          )}
        </div>
        <div
          className={cn(
            "group relative flex min-h-20 flex-1 items-center justify-center gap-2 rounded-[10px] border border-dashed border-input px-3 text-sm text-muted-foreground transition-colors duration-200 ease-d hover:border-foreground/40 hover:bg-muted focus-within:border-primary",
            disabled && "pointer-events-none opacity-60",
          )}
        >
          <ImagePlus size={18} aria-hidden="true" className="transition-transform duration-200 ease-d group-hover:-translate-y-0.5 motion-reduce:transition-none" />
          <input
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif"
            disabled={disabled}
            onChange={onChange}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          <span aria-hidden="true">{dropText}</span>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
