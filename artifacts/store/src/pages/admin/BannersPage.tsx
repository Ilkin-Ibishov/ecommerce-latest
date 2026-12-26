import { useState } from "react";
import { ImageIcon, Plus } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { dButtonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { useI18n } from "@/lib/i18n/context";
import { BannerCard } from "./banners/BannerCard";
import { BannerFormDialog } from "./banners/BannerFormDialog";
import type { Banner } from "./banners/banner-helpers";
import { useBannersData } from "./banners/useBannersData";

export default function BannersPage() {
  const { t } = useI18n();
  // #541: the list needs storefront.view; every change storefront.manage.
  const canManage = useAdminRole().can("storefront.manage");
  const {
    banners,
    products,
    productsBySlug,
    productsLoading,
    productsError,
    loading,
    pageError,
    setPageError,
    reordering,
    togglingId,
    deletingId,
    load,
    saveBanner,
    deleteBanner,
    toggleActive,
    moveBanner,
  } = useBannersData();

  const [modalTarget, setModalTarget] = useState<Banner | "new" | null>(null);
  const { confirm, dialogProps } = useConfirm();
  const nextSortOrder = banners.length === 0 ? 0 : Math.max(...banners.map((b) => b.sort_order)) + 1;

  const handleDelete = (id: string) => {
    confirm({
      title: t("Admin.Banners.deleteBanner"),
      message: t("Admin.Banners.deleteConfirm"),
      destructive: true,
      onConfirm: () => deleteBanner(id),
    });
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("Admin.Banners.title")}
        subtitle={t("Admin.Banners.description")}
        actions={
          canManage && (
            <button type="button" onClick={() => setModalTarget("new")} className={dButtonVariants()}>
              <Plus size={16} aria-hidden="true" /> {t("Admin.Banners.addBanner")}
            </button>
          )
        }
      />

      {pageError && (
        <Notice
          tone="danger"
          action={
            <button type="button" onClick={() => void load()} className={dButtonVariants({ variant: "outline" })}>
              {t("Admin.Common.retry")}
            </button>
          }
          onDismiss={() => setPageError("")}
        >
          {pageError}
        </Notice>
      )}

      {loading ? (
        <div className="text-muted-foreground text-sm">{t("Admin.Common.loading")}</div>
      ) : pageError && banners.length === 0 ? null : banners.length === 0 ? (
        <EmptyState variant="muted" icon={ImageIcon} message={t("Admin.Banners.emptyState")} />
      ) : (
        <div className="max-w-4xl space-y-3">
          {banners.map((b, index) => (
            <BannerCard
              key={b.id}
              banner={b}
              index={index}
              total={banners.length}
              canManage={canManage}
              reordering={reordering}
              toggling={togglingId === b.id}
              deleting={deletingId === b.id}
              productsBySlug={productsBySlug}
              onMove={moveBanner}
              onToggleActive={toggleActive}
              onEdit={setModalTarget}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {modalTarget !== null && (
        <BannerFormDialog
          key={modalTarget === "new" ? "new" : modalTarget.id}
          editing={modalTarget === "new" ? null : modalTarget}
          nextSortOrder={nextSortOrder}
          products={products}
          productsLoading={productsLoading}
          productsError={productsError}
          onClose={() => setModalTarget(null)}
          onSave={saveBanner}
        />
      )}

      <ConfirmDialog {...dialogProps} confirmLabel={t("Admin.Banners.confirmDelete")} cancelLabel={t("Admin.Common.cancel")} />
    </div>
  );
}
