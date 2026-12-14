import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { dBtnPrimary } from "@/components/admin/stock-ui/d-styles";

interface Props {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
}

/** Save row under the open settings section; it sticks to the bottom of the screen while you scroll. */
export function SettingsSaveBar({ dirty, saving, onSave }: Props) {
  const { t } = useI18n();
  return (
    <div className="sticky bottom-[var(--admin-bottom-nav-h,0px)] z-10 -mx-4 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:mx-0 md:rounded-2xl md:border md:px-4">
      <p aria-live="polite" className={cn("text-[13px]", dirty ? "font-medium text-warning" : "text-muted-foreground")}>
        {saving ? t("Admin.StockUi.common.saving") : dirty ? t("Admin.StockUi.common.unsaved") : t("Admin.StockUi.common.allSaved")}
      </p>
      <button type="button" onClick={onSave} disabled={saving} className={dBtnPrimary}>
        {saving ? t("Admin.Common.saving") : t("Admin.Settings.saveChanges")}
      </button>
    </div>
  );
}
