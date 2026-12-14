import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { OrderTransferRow } from "@/lib/queries/order-desk";
import type { DeskResult } from "./useOrderDesk";

/** The owner voids a transfer with a reason; the record stays and stops counting (rules §4). */
export function VoidTransferDialog({
  transfer, amountText, onClose, onVoid,
}: {
  transfer: OrderTransferRow | null;
  amountText: string;
  onClose: () => void;
  onVoid: (reason: string) => Promise<DeskResult | null>;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReason("");
    setError(null);
  }, [transfer?.id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!reason.trim()) {
      setError(t("Admin.OrderDesk.err_void_reason_required"));
      return;
    }
    setBusy(true);
    const r = await onVoid(reason);
    if (r && !r.ok) setError(r.message);
    setBusy(false);
  };

  return (
    <Dialog open={transfer !== null} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Admin.OrderDesk.voidTitle")}</DialogTitle>
          <DialogDescription>{t("Admin.OrderDesk.voidText").replace("{amount}", amountText)}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-4">
          <Field label={t("Admin.OrderDesk.voidReason")} required>
            <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {error && <Notice tone="danger">{error}</Notice>}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {t("Admin.OrderDesk.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={busy}>
              {busy ? t("Admin.OrderDesk.saving") : t("Admin.OrderDesk.confirmVoid")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
