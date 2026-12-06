import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface StocktakeTypoModalProps {
  open: boolean;
  editQty: string;
  onQtyChange: (val: string) => void;
  onCancel: () => void;
  onSave: () => void;
}

export function StocktakeTypoModal({ open, editQty, onQtyChange, onCancel, onSave }: StocktakeTypoModalProps) {
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onCancel(); }}>
      <DialogContent className="max-w-xs">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold">Fix Mistyped Count</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Correct a typing mistake. This preserves the original snapshot time of your observation.
          </DialogDescription>
        </DialogHeader>
        <input
          type="number"
          min="0"
          autoFocus
          aria-label="Counted quantity"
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
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            className="flex-1 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground"
          >
            Save Typo
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
