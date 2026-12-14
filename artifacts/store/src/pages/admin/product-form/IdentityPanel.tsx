import { useI18n } from "@/lib/i18n/context";
import { DPanel } from "@/components/admin/stock-ui/DPanel";
import { F, N } from "./fields";
import type { FormFieldErrors } from "./constants";

interface Props {
  formIdPrefix: string;
  fieldErrors: FormFieldErrors;
  clearFieldError: (key: keyof FormFieldErrors) => void;
  sku: string; setSku: (v: string) => void;
  slug: string; setSlug: (v: string) => void;
  brand: string; setBrand: (v: string) => void;
  brandSuggestions: string[];
  sortOrder: number; setSortOrder: (v: number) => void;
}

/** Code, web address, brand and order in the list: the less-used product fields, kept together. */
export function IdentityPanel(p: Props) {
  const { t } = useI18n();
  const { formIdPrefix, fieldErrors, clearFieldError } = p;
  return (
    <DPanel title={t("Admin.StockUi.productForm.codeTitle")} description={t("Admin.StockUi.productForm.codeHint")}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <F id={`${formIdPrefix}-sku`} label={t("Admin.ProductForm.labelSku")} value={p.sku} onChange={(v) => { p.setSku(v); clearFieldError("sku"); }} placeholder={t("Admin.ProductForm.placeholderSku")} error={fieldErrors.sku} />
        <F id={`${formIdPrefix}-slug`} label={t("Admin.ProductForm.labelSlug")} value={p.slug} onChange={(v) => { p.setSlug(v); clearFieldError("slug"); }} placeholder={t("Admin.ProductForm.placeholderSlug")} error={fieldErrors.slug} />
        <div>
          <F id={`${formIdPrefix}-brand`} label={t("Admin.ProductForm.labelBrand")} value={p.brand} onChange={p.setBrand} placeholder={t("Admin.ProductForm.placeholderBrand")} list={`${formIdPrefix}-brands-list`} />
          <datalist id={`${formIdPrefix}-brands-list`}>
            {p.brandSuggestions.map((name) => <option key={name} value={name} />)}
          </datalist>
        </div>
        <N label={t("Admin.ProductForm.labelSortOrder")} value={p.sortOrder} onChange={p.setSortOrder} integer />
      </div>
    </DPanel>
  );
}
