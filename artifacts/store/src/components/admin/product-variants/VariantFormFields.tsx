import { useI18n } from "@/lib/i18n/context";
import { BarcodeInputButtons } from "../BarcodeInputButtons";

export interface VariantDraft {
  sku: string;
  barcode: string;
  price: number;
  initialQty: number;
  uom: string;
  costPrice: string;
  costIsFree: boolean;
  trackStock: boolean;
  lowThreshold: string;
}

export const EMPTY_VARIANT_DRAFT: VariantDraft = {
  sku: "",
  barcode: "",
  price: 0,
  initialQty: 0,
  uom: "",
  costPrice: "",
  costIsFree: false,
  trackStock: true,
  lowThreshold: "",
};

export function parseLowStockThreshold(trackStock: boolean, raw: string): number | null {
  if (!trackStock || raw.trim() === "") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

interface Props {
  mode: "add" | "edit";
  idPrefix: string;
  draft: VariantDraft;
  onChange: (patch: Partial<VariantDraft>) => void;
  onScanClick: () => void;
}

export function VariantFormFields({ mode, idPrefix, draft, onChange, onScanClick }: Props) {
  const { t } = useI18n();
  const isAdd = mode === "add";
  const skuId = isAdd ? "variant-sku" : `edit-sku-${idPrefix}`;
  const barcodeId = isAdd ? "variant-barcode" : `edit-barcode-${idPrefix}`;
  const priceId = isAdd ? "variant-price" : `edit-price-${idPrefix}`;
  const costId = isAdd ? "variant-cost-price" : `edit-cost-${idPrefix}`;
  const thresholdId = isAdd ? "variant-low-threshold" : `edit-threshold-${idPrefix}`;
  const showFreeCheckbox = isAdd || Number(draft.costPrice) === 0;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      <div>
        <label htmlFor={skuId} className="text-xs text-muted-foreground">{t("Admin.Variants.sku")}</label>
        <input
          id={skuId}
          name={isAdd ? "sku" : undefined}
          value={draft.sku}
          onChange={(e) => onChange({ sku: e.target.value })}
          placeholder={isAdd ? t("Admin.Variants.skuPlaceholder") : undefined}
          className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background"
        />
      </div>
      <div className="col-span-2">
        <label htmlFor={barcodeId} className="text-xs text-muted-foreground">
          {isAdd ? t("Admin.Variants.barcodeScan") : t("Admin.Variants.barcode")}
        </label>
        <div className="flex gap-1">
          <input
            id={barcodeId}
            name={isAdd ? "barcode" : undefined}
            value={draft.barcode}
            onChange={(e) => onChange({ barcode: e.target.value })}
            placeholder={isAdd ? t("Admin.Variants.barcodePlaceholder") : undefined}
            className="min-w-0 flex-1 px-2.5 py-1.5 text-sm rounded border border-border bg-background font-mono"
          />
          <BarcodeInputButtons onScanClick={onScanClick} onGenerated={(code) => onChange({ barcode: code })} />
        </div>
      </div>
      <div>
        <label htmlFor={priceId} className="text-xs text-muted-foreground">{t("Admin.Variants.priceAzn")}</label>
        <input
          id={priceId}
          name={isAdd ? "price" : undefined}
          type="number"
          min={0}
          step="0.01"
          value={draft.price}
          onChange={(e) => onChange({ price: Number(e.target.value) })}
          className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background"
          required
        />
      </div>
      {isAdd && (
        <>
          <div>
            <label htmlFor="variant-initial-qty" className="text-xs text-muted-foreground">{t("Admin.Variants.initialStock")}</label>
            <input
              id="variant-initial-qty"
              name="initial_quantity"
              type="number"
              min={0}
              value={draft.initialQty}
              onChange={(e) => onChange({ initialQty: Number(e.target.value) })}
              className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background"
            />
          </div>
          <div>
            <label htmlFor="variant-uom" className="text-xs text-muted-foreground">{t("Admin.Variants.uom")}</label>
            <input
              id="variant-uom"
              name="unit_of_measure"
              placeholder={t("Admin.Variants.unitPcs")}
              value={draft.uom}
              onChange={(e) => onChange({ uom: e.target.value })}
              className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background"
            />
          </div>
        </>
      )}
      <div>
        <label htmlFor={costId} className="text-xs text-muted-foreground">
          {isAdd ? t("Admin.Variants.costAdmin") : t("Admin.Variants.cost")}
        </label>
        <input
          id={costId}
          name={isAdd ? "cost_price" : undefined}
          type="number"
          min={0}
          step="0.01"
          value={draft.costPrice}
          onChange={(e) => onChange({ costPrice: e.target.value })}
          required={isAdd}
          className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background"
        />
        {showFreeCheckbox && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1 cursor-pointer">
            <input
              type="checkbox"
              name={isAdd ? "cost_is_free" : undefined}
              checked={draft.costIsFree}
              onChange={(e) => onChange({ costIsFree: e.target.checked })}
              className="rounded"
            />
            {t("Admin.Variants.costFree")}
          </label>
        )}
      </div>
      <div>
        <label htmlFor={thresholdId} className="text-xs text-muted-foreground">{t("Admin.Variants.lowThreshold")}</label>
        <input
          id={thresholdId}
          name={isAdd ? "low_stock_threshold" : undefined}
          type="number"
          min={0}
          value={draft.lowThreshold}
          onChange={(e) => onChange({ lowThreshold: e.target.value })}
          disabled={!draft.trackStock}
          placeholder={isAdd ? t("Admin.Variants.thresholdDefault") : undefined}
          className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background disabled:opacity-50"
        />
      </div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground self-end pb-2 cursor-pointer">
        <input
          type="checkbox"
          checked={draft.trackStock}
          onChange={(e) => onChange({ trackStock: e.target.checked })}
          className="rounded"
        />
        {t("Admin.Variants.trackStock")}
      </label>
    </div>
  );
}
