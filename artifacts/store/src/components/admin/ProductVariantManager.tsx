import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { VariantMovementHistoryModal } from "./VariantMovementHistoryModal";
import { BarcodeScannerDialog } from "./BarcodeScannerDialog";
import { BarcodeLabelPrintDialog, type PrintableLabelItem } from "./BarcodeLabelPrintDialog";
import { ProductOptionsPanel } from "./product-variants/ProductOptionsPanel";
import { VariantManagerHeader } from "./product-variants/VariantManagerHeader";
import { VariantAddForm } from "./product-variants/VariantAddForm";
import { VariantList } from "./product-variants/VariantList";
import { VariantArchiveDialog } from "./product-variants/VariantArchiveDialog";
import { useVariantList } from "./product-variants/useVariantList";
import { useVariantCreate } from "./product-variants/useVariantCreate";
import { useVariantEdit } from "./product-variants/useVariantEdit";
import { useVariantLifecycle } from "./product-variants/useVariantLifecycle";
import type { DefaultVariantCallbacks, VariantItem } from "./product-variants/types";

export function ProductVariantManager({
  productId,
  onDefaultVariantBarcodeChange,
  onDefaultVariantChange,
  onVariantsChanged,
}: DefaultVariantCallbacks & {
  productId: string;
  onVariantsChanged?: () => void;
}) {
  const { t } = useI18n();
  const { allows, loading: roleLoading } = useAdminRole();
  // #541: the add and edit forms send the list price and the cost, so they need products.manage + money.view (the
  // POST and PATCH variant routes refuse or strip them otherwise). Fail closed while the session loads.
  const editsVariants = !roleLoading && allows("products.manage+money.view");
  const showStaffNotice = !roleLoading && !editsVariants;

  const { variants, optionTypes, loading, loadError, fetchVariants } = useVariantList(productId, editsVariants, onVariantsChanged);
  const create = useVariantCreate(productId, editsVariants, fetchVariants);
  const callbacks = { onDefaultVariantBarcodeChange, onDefaultVariantChange };
  const edit = useVariantEdit({ editsVariants, optionTypes, fetchVariants, ...callbacks });
  const lifecycle = useVariantLifecycle({ editingId: edit.editingId, setEditingId: edit.setEditingId, fetchVariants, ...callbacks });

  const [activeHistoryVariant, setActiveHistoryVariant] = useState<VariantItem | null>(null);
  const [scanTarget, setScanTarget] = useState<"add" | "edit" | null>(null);
  const [printItems, setPrintItems] = useState<PrintableLabelItem[] | null>(null);

  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <VariantManagerHeader
        productId={productId}
        editsVariants={editsVariants}
        canPrint={variants.length > 0}
        showAddForm={create.showAddForm}
        onToggleAdd={() => create.setShowAddForm(!create.showAddForm)}
        onPrint={setPrintItems}
      />

      {editsVariants && (
        <ProductOptionsPanel productId={productId} optionTypes={optionTypes} onChanged={fetchVariants} />
      )}

      {editsVariants && create.showAddForm && (
        <VariantAddForm create={create} optionTypes={optionTypes} onScanClick={() => setScanTarget("add")} />
      )}

      {loadError && <p role="alert" className="text-xs text-destructive">{loadError}</p>}
      {lifecycle.lifecycleError && <p role="alert" className="text-xs text-destructive">{lifecycle.lifecycleError}</p>}

      <VariantList
        loading={loading}
        variants={variants}
        context={{ editsVariants, optionTypes, edit, lifecycle, onHistory: setActiveHistoryVariant, onScanClick: () => setScanTarget("edit") }}
      />

      {showStaffNotice && (
        <div className="flex items-center gap-2 text-xs text-amber-500/90 pt-1">
          <AlertCircle size={14} />
          <span>{t("Admin.Variants.staffNotice")}</span>
        </div>
      )}

      {activeHistoryVariant && (
        <VariantMovementHistoryModal
          variantId={activeHistoryVariant.id}
          variantLabel={t("Admin.Variants.historyLabel").replace("{name}", activeHistoryVariant.sku || activeHistoryVariant.id).replace("{price}", String(activeHistoryVariant.price))}
          onClose={() => setActiveHistoryVariant(null)}
        />
      )}

      <BarcodeScannerDialog
        open={scanTarget !== null}
        onOpenChange={(open) => { if (!open) setScanTarget(null); }}
        onDetected={(code) => {
          if (scanTarget === "add") create.patchAdd({ barcode: code });
          else if (scanTarget === "edit") edit.patchEdit({ barcode: code });
        }}
      />

      <BarcodeLabelPrintDialog
        open={printItems !== null}
        onOpenChange={(open) => { if (!open) setPrintItems(null); }}
        items={printItems ?? []}
        onBarcodeGenerated={(variantId, code) => {
          if (variants.find((v) => v.id === variantId)?.is_default) {
            onDefaultVariantBarcodeChange?.(code);
          }
          void fetchVariants();
        }}
      />
      <VariantArchiveDialog lifecycle={lifecycle} />
    </div>
  );
}
