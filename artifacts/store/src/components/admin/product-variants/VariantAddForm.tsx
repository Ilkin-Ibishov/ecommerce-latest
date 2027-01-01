import { useI18n } from "@/lib/i18n/context";
import { VariantFormFields } from "./VariantFormFields";
import type { ProductOptionTypeDto } from "./ProductOptionsPanel";
import type { useVariantCreate } from "./useVariantCreate";

export function VariantAddForm({
  create,
  optionTypes,
  onScanClick,
}: {
  create: ReturnType<typeof useVariantCreate>;
  optionTypes: ProductOptionTypeDto[];
  onScanClick: () => void;
}) {
  const { t } = useI18n();
  const { addDraft, patchAdd, saving, error, handleCreateVariant } = create;
  return (
    <form onSubmit={handleCreateVariant} noValidate className="p-4 rounded-lg border border-border bg-muted/20 space-y-3">
      <h3 className="text-sm font-semibold">{t("Admin.Variants.newDetails")}</h3>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <VariantFormFields mode="add" idPrefix="add" draft={addDraft} optionTypes={optionTypes} onChange={patchAdd} onScanClick={onScanClick} />
      <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50">
        {saving ? t("Admin.Common.saving") : t("Admin.Variants.create")}
      </button>
    </form>
  );
}
