import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/context";

export function ProductNotFound() {
  const { t } = useI18n();
  return (
    <div className="max-w-3xl space-y-4">
      <AdminPageHeader
        title={t("Admin.ProductForm.notFound")}
        back={{ href: "/admin/products", label: t("Admin.ProductForm.backToProducts") }}
      />
      <p className="text-muted-foreground">{t("Admin.ProductForm.notFoundHint")}</p>
    </div>
  );
}

export function ProductLoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="max-w-3xl space-y-6">
      <AdminPageHeader
        title={t("Admin.ProductForm.editProduct")}
        back={{ href: "/admin/products", label: t("Admin.ProductForm.backToProducts") }}
      />
      <Notice tone="danger"
        action={
          <button type="button" onClick={onRetry} className={dButtonVariants({ variant: "outline" })}>
            {t("Admin.Common.retry")}
          </button>
        }
      >
        <p className="font-medium">{t("Admin.ProductForm.loadError")}</p>
      </Notice>
    </div>
  );
}
