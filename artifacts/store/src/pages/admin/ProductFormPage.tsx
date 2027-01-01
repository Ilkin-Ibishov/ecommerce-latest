import { useId, useState } from "react";
import { ProductImagePanel } from "@/components/admin/ProductImagePanel";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { getStoreId } from "@/lib/store-context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import { useI18n } from "@/lib/i18n/context";
import { FORM_COPY } from "./product-form/constants";
import { SaveBar } from "./product-form/SaveBar";
import { ProductFormSkeleton } from "./product-form/ProductFormSkeleton";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { TranslationsSection, SpecsSection } from "./product-form/FormSections";
import { NewProductImages } from "./product-form/NewProductImages";
import { ProductBarcodeSection } from "./product-form/ProductBarcodeSection";
import { ExistingProductVariants } from "./product-form/ExistingProductVariants";
import { NewProductMatrix } from "./product-form/NewProductMatrix";
import { ProductFormSidebar } from "./product-form/ProductFormSidebar";
import { ProductLoadError, ProductNotFound } from "./product-form/ProductLoadStates";
import { emptyFormSnapshot, formSnapshot } from "./product-form/form-snapshot";
import { useProductFormState } from "./product-form/useProductFormState";
import { useProductDraft } from "./product-form/useProductDraft";
import { useProductSave } from "./product-form/useProductSave";
import { useBrandSuggestions } from "./product-form/useBrandSuggestions";
import { useProductLoader } from "./product-form/useProductLoader";

import { dButtonVariants } from "@/components/ui/button";
export default function ProductFormPage({ productId }: { productId?: string }) {
  const { t, locale } = useI18n();
  const { userId: adminUserId, can, allows } = useAdminRole();
  // #541: the form opens with products.view; saving, images and barcodes need products.manage.
  const canManage = can("products.manage");
  const canCreateMatrix = !productId && allows("products.manage+money.view");
  const storeId = getStoreId();
  const copy = FORM_COPY[locale as keyof typeof FORM_COPY] ?? FORM_COPY.en;
  const formIdPrefix = useId();
  const form = useProductFormState();
  const [variantsVersion, setVariantsVersion] = useState(0);
  const [loadingProduct, setLoadingProduct] = useState(!!productId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(() => (productId ? null : emptyFormSnapshot()));

  const { saving, handleSave } = useProductSave({
    productId, form, useMatrix: canCreateMatrix && form.matrixEnabled, storeId, adminUserId, formIdPrefix, t, copy,
  });

  const currentSnapshot = formSnapshot(form, productId);
  const dirty =
    !loadingProduct &&
    !loadError &&
    !saving &&
    initialSnapshot !== null &&
    currentSnapshot !== initialSnapshot;
  const { dialogProps: unsavedDialogProps } = useUnsavedChanges(dirty);

  const brandSuggestions = useBrandSuggestions();
  useProductLoader(productId, retryCount, { ...form, setLoadError, setNotFound, setLoadingProduct, setInitialSnapshot });
  const { draftRestored, handleDiscardDraft } = useProductDraft(productId, storeId, adminUserId, form);

  const { translations, error, fieldErrors, setFieldErrors } = form;

  if (loadingProduct) return <ProductFormSkeleton />;
  if (notFound) return <ProductNotFound />;
  if (loadError) return <ProductLoadError onRetry={() => { setLoadError(null); setLoadingProduct(true); setRetryCount(c => c + 1); }} />;

  const pageTitle = productId
    ? (translations.find((tr) => tr.lang_code === locale)?.title.trim() || translations.find((tr) => tr.title.trim())?.title || t("Admin.ProductForm.editProduct"))
    : t("Admin.ProductForm.newProduct");

  return (
    <div className="flex flex-col gap-6">
      {canManage && <SaveBar
        title={pageTitle}
        dirty={dirty}
        saving={saving}
        isNew={!productId}
        onSave={handleSave}
        backHref="/admin/products"
        backLabel={t("Admin.ProductForm.backToProducts")}
      />}
      <AdminPageHeader
        className={canManage ? "lg:hidden" : undefined}
        title={pageTitle}
        back={{ href: "/admin/products", label: t("Admin.ProductForm.backToProducts") }}
      />

      {draftRestored && !productId && (
        <Notice
          tone="info"
          action={
            <button
              type="button"
              onClick={handleDiscardDraft}
              className={dButtonVariants({ variant: "outline", size: "sm" })}
            >
              {t("Admin.ProductForm.discardDraft")}
            </button>
          }
        >
          {t("Admin.ProductForm.draftRestored")}
        </Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)] lg:gap-8 xl:gap-10">
        <div className="min-w-0 space-y-6">
          <ProductBarcodeSection productId={productId} form={form} locale={locale} storeId={storeId} adminUserId={adminUserId} />
          {productId ? (
            <Panel title={t("Admin.ProductForm.images")}>
              <ProductImagePanel productId={productId} variantsVersion={variantsVersion} />
            </Panel>
          ) : (
            <NewProductImages images={form.images} setImages={form.setImages} setError={form.setError} />
          )}

          <TranslationsSection
            formIdPrefix={formIdPrefix} activeLang={form.activeLang} setActiveLang={form.setActiveLang}
            translations={translations} setTranslationField={form.setTranslationField} fieldErrors={fieldErrors}
            clearTitleError={() => setFieldErrors((fe) => ({ ...fe, title: undefined }))}
          />

          {productId ? (
            <ExistingProductVariants
              productId={productId}
              form={form}
              onVariantsChanged={() => setVariantsVersion((n) => n + 1)}
              setInitialSnapshot={setInitialSnapshot}
            />
          ) : canCreateMatrix ? (
            <NewProductMatrix form={form} />
          ) : null}

          <SpecsSection specs={form.specs} addSpec={form.addSpec} removeSpec={form.removeSpec} setSpecField={form.setSpecField} />
        </div>

        <ProductFormSidebar
          productId={productId} form={form} formIdPrefix={formIdPrefix} copy={copy}
          canManage={canManage} canCreateMatrix={canCreateMatrix} brandSuggestions={brandSuggestions}
          canSeePurchases={can("stock.view")}
        />
      </div>
      <ConfirmDialog {...unsavedDialogProps} />
    </div>
  );
}
