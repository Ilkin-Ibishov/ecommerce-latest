import { Link } from "wouter";
import { ArrowLeft, CheckCircle2, Sparkles, Save, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { StocktakeVarianceResponse } from "./types";

interface Props {
  stocktake: StocktakeVarianceResponse["stocktake"];
  hasItems: boolean;
  isDraft: boolean;
  isOpeningDraft: boolean;
  posting: boolean;
  savingCosts: boolean;
  postDisabledByState: boolean;
  onDiscard: () => void;
  onSaveCosts: () => void;
  onPost: () => void;
}

export function VarianceHeader({
  stocktake,
  hasItems,
  isDraft,
  isOpeningDraft,
  posting,
  savingCosts,
  postDisabledByState,
  onDiscard,
  onSaveCosts,
  onPost,
}: Props) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
      <div className="flex items-center gap-3">
        <Link href="/admin/stocktakes" className="p-2 -ml-2 rounded-lg text-muted-foreground hover:bg-muted">
          <ArrowLeft size={20} />
        </Link>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-foreground">{stocktake.title}</h1>
            {stocktake.is_opening_count && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                <Sparkles size={12} /> {t("Admin.Stocktakes.openingCount")}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground font-mono mt-0.5">{stocktake.stocktake_number}</p>
        </div>
      </div>

      {isDraft && (
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onDiscard}
            disabled={posting || savingCosts}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-destructive/40 text-destructive text-xs font-medium hover:bg-destructive/10 disabled:opacity-50"
          >
            <Trash2 size={14} /> {t("Admin.Common.delete")}
          </button>
          {isOpeningDraft && hasItems && (
            <button
              type="button"
              onClick={onSaveCosts}
              disabled={savingCosts || posting}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-primary text-primary font-semibold text-sm hover:bg-primary/10 disabled:opacity-50"
            >
              <Save size={16} />
              {savingCosts ? t("Admin.Common.saving") : t("Admin.Common.save")}
            </button>
          )}
          <button
            type="button"
            onClick={onPost}
            disabled={posting || savingCosts || postDisabledByState}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground font-bold text-sm hover:opacity-90 disabled:opacity-50 shadow-md"
          >
            <CheckCircle2 size={18} />
            {posting ? t("Admin.Stocktakes.posting") : t("Admin.Stocktakes.postStocktake")}
          </button>
        </div>
      )}
    </div>
  );
}
