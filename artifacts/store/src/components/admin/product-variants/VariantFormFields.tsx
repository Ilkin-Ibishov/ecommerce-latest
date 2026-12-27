import { useI18n } from "@/lib/i18n/context";
import { BarcodeInputButtons } from "../BarcodeInputButtons";
import type { ProductOptionTypeDto } from "./ProductOptionsPanel";

export interface VariantDraft {
  sku: string;
  barcode: string;
  price: string;
  initialQty: number;
  uom: string;
  costPrice: string;
  costIsFree: boolean;
  trackStock: boolean;
  lowThreshold: string;
  /** Option selections keyed by `option_type_id` -> `option_value_id`. */
  optionValues: Record<string, string>;
}

export const EMPTY_VARIANT_DRAFT: VariantDraft = {
  sku: "",
  barcode: "",
  price: "",
  initialQty: 0,
  uom: "",
  costPrice: "",
  costIsFree: false,
  trackStock: true,
  lowThreshold: "",
  optionValues: {},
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
  optionTypes?: ProductOptionTypeDto[];
  onChange: (patch: Partial<VariantDraft>) => void;
  onScanClick: () => void;
}

export function VariantFormFields({ mode, idPrefix, draft, optionTypes = [], onChange, onScanClick }: Props) {
  const { t } = useI18n();
  const isAdd = mode === "add";
  const skuId = isAdd ? "variant-sku" : `edit-sku-${idPrefix}`;
  const barcodeId = isAdd ? "variant-barcode" : `edit-barcode-${idPrefix}`;
  const priceId = isAdd ? "variant-price" : `edit-price-${idPrefix}`;
  const costId = isAdd ? "variant-cost-price" : `edit-cost-${idPrefix}`;
  const uomId = isAdd ? "variant-uom" : `edit-uom-${idPrefix}`;
  const thresholdId = isAdd ? "variant-low-threshold" : `edit-threshold-${idPrefix}`;
  const showFreeCheckbox = isAdd || (draft.costPrice.trim() !== "" && Number(draft.costPrice) === 0);

  return (
    <div className="space-y-3">
      {optionTypes.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {optionTypes.map((ot) => {
            const selectId = `${idPrefix}-opt-${ot.id}`;
            return (
              <div key={ot.id}>
                <label htmlFor={selectId} className="text-xs text-muted-foreground">{ot.name}</label>
                <select
                  id={selectId}
                  value={draft.optionValues[ot.id] ?? ""}
                  onChange={(e) => onChange({ optionValues: { ...draft.optionValues, [ot.id]: e.target.value } })}
                  className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-sm"
                >
                  <option value="">{t("Admin.Variants.optionSelectNone")}</option>
                  {ot.values.map((v) => (
                    <option key={v.id} value={v.id}>{v.value}</option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      )}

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
            min={draft.trackStock ? 0.01 : 0}
            step="0.01"
            value={draft.price}
            onChange={(e) => onChange({ price: e.target.value })}
            className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background"
            required
          />
        </div>
        {isAdd && (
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
        )}
        <div>
          <label htmlFor={uomId} className="text-xs text-muted-foreground">{t("Admin.Variants.uom")}</label>
          <input
            id={uomId}
            name={isAdd ? "unit_of_measure" : undefined}
            placeholder={t("Admin.Variants.unitPcs")}
            value={draft.uom}
            onChange={(e) => onChange({ uom: e.target.value })}
            className="w-full px-2.5 py-1.5 text-sm rounded border border-border bg-background"
          />
        </div>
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
    </div>
  );
}
