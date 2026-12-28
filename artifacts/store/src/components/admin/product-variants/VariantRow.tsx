import { History, Pencil } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { VariantLifecycleButtons } from "./VariantLifecycleButtons";
import { VariantSummary } from "./VariantSummary";
import { VariantEditForm } from "./VariantEditForm";
import type { ProductOptionTypeDto } from "./ProductOptionsPanel";
import type { VariantEditState } from "./useVariantEdit";
import type { VariantLifecycleState } from "./useVariantLifecycle";
import type { VariantItem } from "./types";

export interface VariantRowContext {
  editsVariants: boolean;
  optionTypes: ProductOptionTypeDto[];
  edit: VariantEditState;
  lifecycle: VariantLifecycleState;
  onHistory: (v: VariantItem) => void;
  onScanClick: () => void;
}

export function VariantRow({ variant: v, context }: { variant: VariantItem; context: VariantRowContext }) {
  const { t } = useI18n();
  const { editsVariants, optionTypes, edit, lifecycle, onHistory, onScanClick } = context;
  const { editingId, setEditingId, startEdit } = edit;
  const { lifecycleBusyId, setArchiveTarget, setDeleteTarget, runLifecycleAction } = lifecycle;
  const isArchived = Boolean(v.archived_at);
  return (
    <div className={`p-3 rounded-lg border border-border transition space-y-3 ${isArchived ? "bg-muted/20 opacity-75" : "bg-background/50 hover:bg-muted/20"}`}>
      <div className="flex flex-col gap-3">
        <VariantSummary variant={v} />
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto sm:mr-2 sm:text-right">
            <span className={`font-mono text-sm font-bold ${v.track_stock === false ? "text-muted-foreground" : v.on_hand <= 0 ? "text-destructive" : v.low_stock_threshold != null && v.on_hand <= v.low_stock_threshold ? "text-orange-400" : "text-emerald-500"}`}>
              {t("Admin.Variants.onHand").replace("{count}", String(v.on_hand))}
            </span>
          </div>
          {editsVariants && (
            <VariantLifecycleButtons
              isDefault={v.is_default}
              isArchived={isArchived}
              busy={lifecycleBusyId === v.id}
              onSetDefault={() => void runLifecycleAction(v, "set-default")}
              onArchive={() => setArchiveTarget(v)}
              onRestore={() => void runLifecycleAction(v, "restore")}
              onDelete={() => setDeleteTarget(v)}
            />
          )}
          {editsVariants && !isArchived && (
            <button
              type="button"
              onClick={() => editingId === v.id ? setEditingId(null) : startEdit(v)}
              className="flex min-h-9 items-center gap-1 whitespace-nowrap px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition"
            >
              <Pencil size={12} /> {editingId === v.id ? t("Admin.Variants.close") : t("Admin.Common.edit")}
            </button>
          )}
          <button
            type="button"
            onClick={() => onHistory(v)}
            className="flex min-h-9 items-center gap-1 whitespace-nowrap px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition"
            title={t("Admin.Variants.auditTitle")}
          >
            <History size={13} /> {t("Admin.Variants.audit")}
          </button>
        </div>
      </div>

      {editsVariants && !isArchived && editingId === v.id && (
        <VariantEditForm variant={v} edit={edit} optionTypes={optionTypes} onScanClick={onScanClick} />
      )}
    </div>
  );
}
