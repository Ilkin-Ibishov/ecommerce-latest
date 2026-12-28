import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "../ConfirmDialog";
import type { VariantLifecycleState } from "./useVariantLifecycle";

export function VariantArchiveDialog({ lifecycle }: { lifecycle: VariantLifecycleState }) {
  const { t } = useI18n();
  const { archiveTarget, setArchiveTarget, runLifecycleAction } = lifecycle;
  return (
    <ConfirmDialog
      open={archiveTarget !== null}
      title={t("Admin.Variants.archiveTitle")}
      message={
        archiveTarget && archiveTarget.track_stock !== false && archiveTarget.on_hand > 0
          ? t("Admin.Variants.archiveStockWarning").replace("{count}", String(archiveTarget.on_hand))
          : t("Admin.Variants.archiveConfirm")
      }
      confirmLabel={t("Admin.Variants.archive")}
      cancelLabel={t("Admin.Common.cancel")}
      destructive={true}
      onConfirm={() => {
        const target = archiveTarget;
        setArchiveTarget(null);
        if (target) void runLifecycleAction(target, "archive");
      }}
      onCancel={() => setArchiveTarget(null)}
    />
  );
}
