import { useId } from "react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

import { controlVariantsD } from "@/components/ui/input";
interface Props {
  label: string;
  hexValue: string;
  onChange: (hex: string) => void;
  error?: string;
  fieldId?: string;
}

/** A colour as six hex digits with a live swatch. The swatch shows the owner's own colour, so it is set inline. */
export function ColorPickerField({ label, hexValue, onChange, error, fieldId }: Props) {
  const { t } = useI18n();
  const inputId = useId();
  const isValid = hexValue.length === 0 || /^[0-9a-fA-F]{6}$/.test(hexValue);
  const hasError = Boolean(error) || !isValid;
  const previewColor = /^[0-9a-fA-F]{6}$/.test(hexValue) ? `#${hexValue}` : undefined;

  return (
    <div className="space-y-1.5" data-field={fieldId}>
      <label htmlFor={inputId} className="block text-[13px] font-medium capitalize text-foreground">{label}</label>
      <div className="flex items-center gap-2">
        <div
          className={cn("size-11 shrink-0 rounded-[10px] border border-border transition-colors duration-200 ease-d", !previewColor && "bg-muted")}
          style={previewColor ? { backgroundColor: previewColor } : undefined}
          aria-label={t("Admin.Settings.colorPreview").replace("{color}", label)}
        />
        <div className="relative flex-1">
          <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-subtle">#</span>
          <input
            id={inputId}
            type="text"
            aria-label={label}
            aria-invalid={hasError ? "true" : "false"}
            aria-describedby={hasError && fieldId ? `${fieldId}-err` : undefined}
            value={hexValue}
            onChange={(e) => onChange(e.target.value.replace(/[^0-9a-fA-F]/g, "").slice(0, 6))}
            maxLength={6}
            placeholder="000000"
            className={cn(controlVariantsD(), "pl-7 font-mono uppercase")}
          />
        </div>
      </div>
      {hasError && (
        <p id={fieldId ? `${fieldId}-err` : undefined} className="text-xs text-destructive">{error || t("Admin.Settings.invalidHexColor")}</p>
      )}
    </div>
  );
}
