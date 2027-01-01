import { useI18n } from "@/lib/i18n/context";
import { VariantFormFields } from "./VariantFormFields";
import type { ProductOptionTypeDto } from "./ProductOptionsPanel";
import type { VariantEditState } from "./useVariantEdit";
import type { VariantItem } from "./types";

export function VariantEditForm({
  variant,
  edit,
  optionTypes,
  onScanClick,
}: {
  variant: VariantItem;
  edit: VariantEditState;
  optionTypes: ProductOptionTypeDto[];
  onScanClick: () => void;
}) {
  const { t } = useI18n();
  const { setEditingId, editDraft, patchEdit, editSaving, editError, handleSaveEdit } = edit;
  return (
    <form onSubmit={(e) => handleSaveEdit(e, variant)} noValidate className="pt-3 border-t border-border/60 space-y-3">
      {editError && <p role="alert" className="text-xs text-destructive">{editError}</p>}
      <VariantFormFields mode="edit" idPrefix={variant.id} draft={editDraft} optionTypes={optionTypes} onChange={patchEdit} onScanClick={onScanClick} />
      <div className="flex items-center gap-2">
        <button type="submit" disabled={editSaving} className="px-3 py-1.5 rounded bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50">
          {editSaving ? t("Admin.Common.saving") : t("Admin.Variants.saveVariant")}
        </button>
        <button type="button" onClick={() => setEditingId(null)} className="px-3 py-1.5 rounded bg-muted text-muted-foreground text-xs hover:bg-muted/80">
          {t("Admin.Common.cancel")}
        </button>
      </div>
    </form>
  );
}
