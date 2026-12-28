import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { InlineRename } from "./InlineRename";
import type { ProductOptionTypeDto, ProductOptionValueDto } from "./ProductOptionsPanel";

interface Props {
  optionType: ProductOptionTypeDto;
  busy: boolean;
  valueDraft: string;
  onDraftChange: (text: string) => void;
  onAddValue: () => void;
  onRemoveType: () => void;
  onRemoveValue: (v: ProductOptionValueDto) => void;
  onRenameType: (next: string, done: () => void) => void;
  onRenameValue: (v: ProductOptionValueDto, next: string, done: () => void) => void;
}

export function OptionTypeCard({ optionType: ot, busy, valueDraft, onDraftChange, onAddValue, onRemoveType, onRemoveValue, onRenameType, onRenameValue }: Props) {
  const { t } = useI18n();
  return (
    <div className="rounded-md border border-border bg-background px-3 py-2 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold">
          <InlineRename label={ot.name} maxLength={50} busy={busy} editAria={t("Admin.Variants.renameOptionAria").replace("{name}", ot.name)} onSave={onRenameType} />
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={onRemoveType}
          aria-label={t("Admin.Variants.removeOptionAria").replace("{name}", ot.name)}
          className="text-muted-foreground hover:text-destructive disabled:opacity-50"
        >
          <X size={14} aria-hidden />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {ot.values.map((v) => (
          <span key={v.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs">
            <InlineRename
              maxLength={100}
              label={v.value}
              busy={busy}
              editAria={t("Admin.Variants.renameValueAria").replace("{value}", v.value)}
              onSave={(next, done) => onRenameValue(v, next, done)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => onRemoveValue(v)}
              aria-label={t("Admin.Variants.removeValueAria").replace("{value}", v.value)}
              className="text-muted-foreground hover:text-destructive disabled:opacity-50"
            >
              <X size={12} aria-hidden />
            </button>
          </span>
        ))}
        <div className="flex items-center gap-1">
          <input
            value={valueDraft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onAddValue(); } }}
            placeholder={t("Admin.Variants.addOptionValuePlaceholder")}
            aria-label={`${ot.name}: ${t("Admin.Variants.addOptionValuePlaceholder")}`}
            className="w-28 rounded border border-border bg-background px-2 py-0.5 text-xs"
          />
          <button
            type="button"
            disabled={busy || !valueDraft.trim()}
            onClick={onAddValue}
            className="rounded border border-border px-2 py-0.5 text-xs hover:bg-muted disabled:opacity-50"
          >
            {t("Admin.Variants.addValue")}
          </button>
        </div>
      </div>
    </div>
  );
}
