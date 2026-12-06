import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface StocktakeTypoModalProps {
  open: boolean;
  editQty: string;
  onQtyChange: (val: string) => void;
  onCancel: () => void;
  onSave: () => void;
}

export function StocktakeTypoModal({ open, editQty, onQtyChange, onCancel, onSave }: StocktakeTypoModalProps) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onCancel(); }}>
      <DialogContent className="max-w-xs">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold">{t("Admin.Stocktakes.typoTitle")}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {t("Admin.Stocktakes.typoDescription")}
          </DialogDescription>
        </DialogHeader>
        <input
          type="number"
          min="0"
          autoFocus
          aria-label={t("Admin.Stocktakes.countedQuantity")}
          value={editQty}
          onChange={(e) => onQtyChange(e.target.value)}
          className="w-full p-2.5 rounded-lg border border-input bg-background font-bold text-center text-lg"
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2 text-xs font-semibold rounded-lg bg-muted text-muted-foreground"
          >
            {t("Admin.Common.cancel")}
          </button>
          <button
            type="button"
            onClick={onSave}
            className="flex-1 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground"
          >
            {t("Admin.Stocktakes.saveTypo")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
