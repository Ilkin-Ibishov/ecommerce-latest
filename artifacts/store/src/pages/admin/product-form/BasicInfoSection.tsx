import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { F, DecimalField, N } from "./fields";
import { FORM_COPY } from "./constants";
import type { FormFieldErrors } from "./constants";

interface Props {
  formIdPrefix: string;
  productId?: string;
  copy: (typeof FORM_COPY)[keyof typeof FORM_COPY];
  fieldErrors: FormFieldErrors;
  clearFieldError: (key: keyof FormFieldErrors) => void;
  sku: string; setSku: (v: string) => void;
  slug: string; setSlug: (v: string) => void;
  priceInput: string; setPriceInput: (v: string) => void;
  originalPriceInput: string; setOriginalPriceInput: (v: string) => void;
  brand: string; setBrand: (v: string) => void;
  brandSuggestions: string[];
  stock: number; setStock: (v: number) => void;
  costInput: string; setCostInput: (v: string) => void;
  costIsFree: boolean; setCostIsFree: (v: boolean) => void;
  sortOrder: number; setSortOrder: (v: number) => void;
  isFeatured: boolean; setIsFeatured: (v: boolean) => void;
  isOnSale: boolean; setIsOnSale: (v: boolean) => void;
  isDeal: boolean; setIsDeal: (v: boolean) => void;
}

export function BasicInfoSection(p: Props) {
  const { t } = useI18n();
  const { formIdPrefix, productId, copy, fieldErrors, clearFieldError } = p;

  const parsedPricePreview = Number(p.priceInput.trim());
  const parsedOriginalPreview = Number(p.originalPriceInput.trim());
  const showDiscountHint =
    p.priceInput.trim() !== "" &&
    p.originalPriceInput.trim() !== "" &&
    Number.isFinite(parsedPricePreview) &&
    Number.isFinite(parsedOriginalPreview) &&
    parsedPricePreview > 0 &&
    parsedOriginalPreview > parsedPricePreview;

  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <h2 className="font-semibold">{t("Admin.ProductForm.basicInfo")}</h2>
      <div className="grid grid-cols-2 gap-4">
        <F id={`${formIdPrefix}-sku`} label={t("Admin.ProductForm.labelSku")} value={p.sku} onChange={(v) => { p.setSku(v); clearFieldError("sku"); }} placeholder={t("Admin.ProductForm.placeholderSku")} error={fieldErrors.sku} />
        <F id={`${formIdPrefix}-slug`} label={t("Admin.ProductForm.labelSlug")} value={p.slug} onChange={(v) => { p.setSlug(v); clearFieldError("slug"); }} placeholder={t("Admin.ProductForm.placeholderSlug")} error={fieldErrors.slug} />
        <DecimalField id={`${formIdPrefix}-price`} label={t("Admin.ProductForm.labelPrice")} value={p.priceInput} onChange={(v) => { p.setPriceInput(v); clearFieldError("price"); }} error={fieldErrors.price} min={0.01} required />
        <DecimalField id={`${formIdPrefix}-originalPrice`} label={t("Admin.ProductForm.labelOriginalPrice")} value={p.originalPriceInput} onChange={(v) => { p.setOriginalPriceInput(v); clearFieldError("originalPrice"); }} placeholder={t("Admin.ProductForm.placeholderOriginalPrice")} error={fieldErrors.originalPrice} />
        <div>
          <F
            id={`${formIdPrefix}-brand`}
            label={t("Admin.ProductForm.labelBrand")}
            value={p.brand}
            onChange={p.setBrand}
            placeholder={t("Admin.ProductForm.placeholderBrand")}
            list={`${formIdPrefix}-brands-list`}
          />
          <datalist id={`${formIdPrefix}-brands-list`}>
            {p.brandSuggestions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        {productId ? (
          <div>
            <label className="block text-sm font-medium mb-1">{t("Admin.ProductForm.labelStock")}</label>
            <div data-testid="product-stock-readonly" className="w-full px-3 py-2 rounded-lg border border-border bg-muted/40 text-sm font-medium">
              {p.stock}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {copy.stockManagedInInventory}{" "}
              <Link href="/admin/inventory" className="text-brand hover:underline">
                {t("Admin.Nav.inventory")}
              </Link>
            </p>
          </div>
        ) : (
          <N label={copy.openingStock} value={p.stock} onChange={p.setStock} integer />
        )}
        {!productId && (
          <div>
            <DecimalField id={`${formIdPrefix}-cost`} label={copy.openingCost} value={p.costInput} onChange={(v) => { p.setCostInput(v); clearFieldError("cost"); }} error={fieldErrors.cost} required />
            <label className="flex items-center gap-2 text-xs text-muted-foreground mt-1 cursor-pointer">
              <input type="checkbox" checked={p.costIsFree} onChange={(e) => { p.setCostIsFree(e.target.checked); clearFieldError("cost"); }} className="w-4 h-4" />
              {copy.costFree}
            </label>
          </div>
        )}
        <N label={t("Admin.ProductForm.labelSortOrder")} value={p.sortOrder} onChange={p.setSortOrder} integer />
      </div>
      {showDiscountHint && (
        <p className="text-xs text-green-600 font-medium">
          ✓ {t("Admin.ProductForm.discountHint").replace("{percent}", String(Math.round(((parsedOriginalPreview - parsedPricePreview) / parsedOriginalPreview) * 100)))}
        </p>
      )}
      <div className="flex gap-6">
        {([[t("Admin.ProductForm.checkFeatured"), p.isFeatured, p.setIsFeatured], [t("Admin.ProductForm.checkOnSale"), p.isOnSale, p.setIsOnSale], [t("Admin.ProductForm.checkDealOfDay"), p.isDeal, p.setIsDeal]] as const).map(([label, val, setter]) => (
          <label key={label} className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={val} onChange={(e) => setter(e.target.checked)} className="w-4 h-4" />
            {label}
          </label>
        ))}
      </div>
    </div>
  );
}
