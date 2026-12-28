import { Link } from "wouter";
import { Check } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { Panel } from "@/components/ui/panel";
import { DecimalField, N } from "./fields";
import { FlagSwitch } from "./FlagSwitch";
import type { FORM_COPY, FormFieldErrors } from "./constants";

import { D_HINT, D_LABEL } from "@/lib/design/d-classes";
interface Props {
  formIdPrefix: string;
  productId?: string;
  copy: (typeof FORM_COPY)[keyof typeof FORM_COPY];
  fieldErrors: FormFieldErrors;
  clearFieldError: (key: keyof FormFieldErrors) => void;
  priceInput: string; setPriceInput: (v: string) => void;
  originalPriceInput: string; setOriginalPriceInput: (v: string) => void;
  stock: number; setStock: (v: number) => void;
  costInput: string; setCostInput: (v: string) => void;
  costIsFree: boolean; setCostIsFree: (v: boolean) => void;
  isFeatured: boolean; setIsFeatured: (v: boolean) => void;
  isOnSale: boolean; setIsOnSale: (v: boolean) => void;
  isDeal: boolean; setIsDeal: (v: boolean) => void;
  matrixMode?: boolean;
  matrixFirstPrice?: string;
}

/** Side panel of the product form: price, old price, stock and the shop-window switches. */
export function PricePanel(p: Props) {
  const { t } = useI18n();
  const { formIdPrefix, productId, copy, fieldErrors, clearFieldError, matrixMode = false } = p;
  const effectivePriceStr = matrixMode ? (p.matrixFirstPrice ?? "").trim() : p.priceInput.trim();
  const price = Number(effectivePriceStr);
  const original = Number(p.originalPriceInput.trim());
  const discount =
    effectivePriceStr !== "" && p.originalPriceInput.trim() !== "" &&
    Number.isFinite(price) && Number.isFinite(original) && price > 0 && original > price
      ? Math.round(((original - price) / original) * 100)
      : null;

  return (
    <div className="space-y-4">
      <Panel tone="muted" title={t("Admin.StockUi.productForm.priceTitle")}>
        <div className="space-y-4">
          {matrixMode && (
            <p className={D_HINT}>{t("Admin.Variants.matrixDefaultsNote")}</p>
          )}
          <DecimalField id={`${formIdPrefix}-price`} label={t("Admin.ProductForm.labelPrice")} value={p.priceInput} onChange={(v) => { p.setPriceInput(v); clearFieldError("price"); }} error={fieldErrors.price} min={0.01} required={!matrixMode} suffix="AZN" />
          <DecimalField id={`${formIdPrefix}-originalPrice`} label={t("Admin.ProductForm.labelOriginalPrice")} value={p.originalPriceInput} onChange={(v) => { p.setOriginalPriceInput(v); clearFieldError("originalPrice"); }} placeholder={t("Admin.ProductForm.placeholderOriginalPrice")} error={fieldErrors.originalPrice} suffix="AZN" />
          {discount !== null && (
            <p className="d-fade flex items-center gap-1.5 text-[13px] font-medium text-success">
              <Check size={14} aria-hidden="true" />
              {t("Admin.ProductForm.discountHint").replace("{percent}", String(discount))}
            </p>
          )}
          {!productId && (
            <div>
              <DecimalField id={`${formIdPrefix}-cost`} label={copy.openingCost} value={p.costInput} onChange={(v) => { p.setCostInput(v); clearFieldError("cost"); }} error={fieldErrors.cost} required={!matrixMode} suffix="AZN" />
              <label className="mt-2 flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
                <input type="checkbox" checked={p.costIsFree} onChange={(e) => { p.setCostIsFree(e.target.checked); clearFieldError("cost"); }} className="size-4 accent-foreground" />
                {copy.costFree}
              </label>
            </div>
          )}
          {!matrixMode && (
            <div className="border-t border-border pt-4">
              {productId ? (
                <div>
                  <span className={D_LABEL}>{t("Admin.ProductForm.labelStock")}</span>
                  <div data-testid="product-stock-readonly" className="flex min-h-11 items-center rounded-[10px] bg-background px-3 text-[17px] font-semibold tabular-nums">
                    {p.stock}
                  </div>
                  <p className={D_HINT}>
                    {copy.stockManagedInInventory}{" "}
                    <Link href="/admin/inventory" className="font-medium text-foreground underline underline-offset-2 hover:no-underline">
                      {t("Admin.Nav.inventory")}
                    </Link>
                  </p>
                </div>
              ) : (
                <N label={copy.openingStock} value={p.stock} onChange={p.setStock} integer />
              )}
            </div>
          )}
        </div>
      </Panel>

      <Panel title={t("Admin.StockUi.productForm.showTitle")} className="py-2 sm:py-3 md:py-3">
        <FlagSwitch label={t("Admin.ProductForm.checkFeatured")} hint={t("Admin.StockUi.productForm.featuredHint")} checked={p.isFeatured} onChange={p.setIsFeatured} />
        <FlagSwitch label={t("Admin.ProductForm.checkOnSale")} hint={t("Admin.StockUi.productForm.saleHint")} checked={p.isOnSale} onChange={p.setIsOnSale} />
        <FlagSwitch label={t("Admin.ProductForm.checkDealOfDay")} hint={t("Admin.StockUi.productForm.dealHint")} checked={p.isDeal} onChange={p.setIsDeal} />
      </Panel>
    </div>
  );
}
