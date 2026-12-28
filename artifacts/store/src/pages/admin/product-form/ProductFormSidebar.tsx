import { CategoriesSection } from "./FormSections";
import { IdentityPanel } from "./IdentityPanel";
import { PricePanel } from "./PricePanel";
import { StatusPanel } from "./StatusPanel";
import { useBrandSuggestions } from "./useBrandSuggestions";
import type { ProductFormState } from "./useProductFormState";
import type { FormCopy } from "./validate-product";

export function ProductFormSidebar({ productId, form, formIdPrefix, copy, canManage, canCreateMatrix, brandSuggestions }: {
  productId: string | undefined;
  form: ProductFormState;
  formIdPrefix: string;
  copy: FormCopy;
  canManage: boolean;
  canCreateMatrix: boolean;
  brandSuggestions: ReturnType<typeof useBrandSuggestions>;
}) {
  const { fieldErrors, clearFieldError, status, setStatus, stock } = form;
  return (
    <aside className="min-w-0 space-y-6">
      {productId && canManage && <StatusPanel productId={productId} status={status} onChange={setStatus} stock={stock} />}
      <PricePanel
        formIdPrefix={formIdPrefix} productId={productId} copy={copy} fieldErrors={fieldErrors}
        clearFieldError={clearFieldError}
        priceInput={form.priceInput} setPriceInput={form.setPriceInput}
        originalPriceInput={form.originalPriceInput} setOriginalPriceInput={form.setOriginalPriceInput}
        stock={stock} setStock={form.setStock}
        costInput={form.costInput} setCostInput={form.setCostInput} costIsFree={form.costIsFree} setCostIsFree={form.setCostIsFree}
        isFeatured={form.isFeatured} setIsFeatured={form.setIsFeatured}
        isOnSale={form.isOnSale} setIsOnSale={form.setIsOnSale} isDeal={form.isDeal} setIsDeal={form.setIsDeal}
        matrixMode={canCreateMatrix && form.matrixEnabled}
        matrixFirstPrice={form.matrixRows[0]?.price}
      />
      <CategoriesSection allCategories={form.allCategories} categoryIds={form.categoryIds} setCategoryIds={form.setCategoryIds}
        formIdPrefix={formIdPrefix} error={fieldErrors.category} />
      <IdentityPanel
        formIdPrefix={formIdPrefix} fieldErrors={fieldErrors} clearFieldError={clearFieldError}
        sku={form.sku} setSku={form.setSku} slug={form.slug} setSlug={form.setSlug}
        brand={form.brand} setBrand={form.setBrand} brandSuggestions={brandSuggestions}
        sortOrder={form.sortOrder} setSortOrder={form.setSortOrder}
      />
    </aside>
  );
}
