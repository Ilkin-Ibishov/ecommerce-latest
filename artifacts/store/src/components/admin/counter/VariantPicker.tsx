import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LookupItemList } from "./LookupItemList";
import type { LookupItem } from "./types";
import { useI18n } from "@/lib/i18n/context";

// Several matches: the shared colour barcode is the ordinary case (M3 spec §7). Option values
// first, nothing pre-selected, nothing remembered; variants with nothing available are shown.
export function VariantPicker({ items, onPick, onClose }: {
  items: LookupItem[];
  onPick: (item: LookupItem) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("Admin.Counter.pickerTitle")}</DialogTitle>
        </DialogHeader>
        <LookupItemList items={items} onPick={onPick} />
      </DialogContent>
    </Dialog>
  );
}
