import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { DeliveryWindowFields } from "@/components/delivery/DeliveryWindowFields";
import type { DeliveryWindowInput } from "@/lib/delivery-time";

interface OrderAcceptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: {
    is_pickup?: boolean | null;
    delivery_method_id?: string | null;
    delivery_fee_azn?: number | null;
  };
  canSetFee: boolean;
  initialFee: string;
  initialWindow: DeliveryWindowInput;
  onAccept: (input: { fee: string; window: DeliveryWindowInput }) => Promise<string | null>;
}

/**
 * #710: One-step pending order acceptance (phone verification + optional delivery fee & agreed window).
 */
export function OrderAcceptDialog({
  open,
  onOpenChange,
  order,
  canSetFee,
  initialFee,
  initialWindow,
  onAccept,
}: OrderAcceptDialogProps) {
  const { t } = useI18n();
  const [fee, setFee] = useState(initialFee);
  const [windowInput, setWindowInput] = useState<DeliveryWindowInput>(initialWindow);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFee(initialFee);
      setWindowInput(initialWindow);
      setError(null);
    }
  }, [open, initialFee, initialWindow]);

  const isPickup = order.is_pickup === true;
  const canEditFee = canSetFee && !isPickup && !order.delivery_method_id;
  const feeUnset = !isPickup && (canEditFee ? fee.trim() === "" : order.delivery_fee_azn == null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    const err = await onAccept({ fee: canEditFee ? fee : "", window: windowInput });
    setSubmitting(false);
    if (err) {
      setError(err);
    } else {
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!submitting) onOpenChange(next); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Admin.OrderDetail.acceptOrderTitle")}</DialogTitle>
          <DialogDescription>{t("Admin.OrderDetail.acceptOrderDescription")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {feeUnset && (
            <Notice tone="warning" role={undefined}>
              {t("Admin.OrderDetail.acceptFeeMissingWarning")}
            </Notice>
          )}

          {canEditFee && (
            <Field label={t("Admin.OrderDetail.fieldDelivery")}>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={fee}
                disabled={submitting}
                onChange={(e) => setFee(e.target.value)}
                placeholder="0.00"
                className="tabular"
              />
            </Field>
          )}

          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-sm font-medium text-ink">
              {t(isPickup ? "DeliveryTime.agreedWindowPickupTitle" : "DeliveryTime.agreedWindowTitle")}
            </p>
            <DeliveryWindowFields
              value={windowInput}
              onChange={setWindowInput}
              disabled={submitting}
              allowClear
              methodId={order.delivery_method_id}
            />
          </div>

          {error && <Notice tone="danger">{error}</Notice>}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className={dButtonVariants({ variant: "outline" })}
            >
              {t("Admin.Common.cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={dButtonVariants()}
            >
              {submitting ? t("Admin.Common.saving") : t("Admin.OrderDetail.acceptConfirm")}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
