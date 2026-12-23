import { useId } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";
interface Props {
  open: boolean;
  setOpen: (open: boolean) => void;
  receiptNumber: string;
  actionLoading: boolean;
  reason: string;
  setReason: (value: string) => void;
  error: string | null;
  setError: (value: string | null) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function ReverseReceiptDialog({
  open,
  setOpen,
  receiptNumber,
  actionLoading,
  reason,
  setReason,
  error,
  setError,
  onSubmit,
}: Props) {
  const { t } = useI18n();
  const reverseReasonId = useId();
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !actionLoading) setOpen(false); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Admin.Receipts.reverse")}</DialogTitle>
          <DialogDescription>{t("Admin.Receipts.confirmReverse").replace("{number}", receiptNumber)}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          {error && (
            <div role="alert" className="text-xs text-destructive bg-destructive/10 p-2.5 rounded-lg">
              {error}
            </div>
          )}
          <div className="space-y-1.5">
            <label htmlFor={reverseReasonId} className="block text-xs font-medium text-foreground">
              {t("Admin.Receipts.reversalReason")}
            </label>
            <textarea
              id={reverseReasonId}
              rows={3}
              autoFocus
              required
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError(null);
              }}
              placeholder={t("Admin.Receipts.reasonPlaceholder")}
              className={cn(controlVariantsD(), "w-full resize-none")}
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              disabled={actionLoading}
              onClick={() => setOpen(false)}
              className={cn(dButtonVariants({ variant: "outline" }), "text-muted-foreground")}
            >
              {t("Admin.Common.close")}
            </button>
            <button
              type="submit"
              disabled={actionLoading || !reason.trim()}
              className="px-4 py-2 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 transition disabled:opacity-50"
            >
              {actionLoading ? t("Admin.Common.saving") : t("Admin.Receipts.reverse")}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
