import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { Loader2 } from "lucide-react";
import { computeChange } from "./counter-input";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { LEG_LABEL_KEYS } from "./SplitPaymentEditor";
import type { TillPayment } from "./useTillPayment";

import { dButtonVariants } from "@/components/ui/button";
export function PaymentConfirmationModal({
  open,
  onClose,
  onConfirm,
  totalAmount,
  till,
  tenderedAmount,
  onTenderedAmountChange,
  pending,
  requiresReason = false,
  reason = "",
  onReasonChange = () => {},
  lineDiscounts = 0,
  saleDiscount = 0,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  totalAmount: number;
  till: TillPayment;
  tenderedAmount: string;
  onTenderedAmountChange: (val: string) => void;
  pending: boolean;
  requiresReason?: boolean;
  reason?: string;
  onReasonChange?: (val: string) => void;
  /** AZN off by the products' own discounts and by the sale discount; a changed unit price is in neither. */
  lineDiscounts?: number;
  saleDiscount?: number;
}) {
  const { t } = useI18n();
  const reasonId = useId();
  const reasonHintId = useId();
  const reasonErrId = useId();
  const reasonRef = useRef<HTMLTextAreaElement | null>(null);
  const [reasonEdited, setReasonEdited] = useState(false);
  const [reasonInvalid, setReasonInvalid] = useState(false);

  useEffect(() => {
    if (!open) {
      setReasonEdited(false);
      setReasonInvalid(false);
    }
  }, [open]);

  const tenderedNum = parseFloat(tenderedAmount);
  const isCash = till.choice === "cash";
  const hasTendered = tenderedAmount.trim() !== "" && !isNaN(tenderedNum);
  const { sufficient: isSufficient, change: changeDue } = computeChange(tenderedAmount, totalAmount);

  // Quick cash note suggestions (e.g. 10, 20, 50, 100 AZN)
  const quickSuggestions = useMemo(() => {
    const list: number[] = [totalAmount];
    const notes = [5, 10, 20, 50, 100, 200];
    for (const note of notes) {
      if (note > totalAmount && !list.includes(note)) {
        list.push(note);
      }
    }
    return list.slice(0, 4);
  }, [totalAmount]);

  const cashSufficient = totalAmount <= 0 ? (!hasTendered || isSufficient) : isSufficient;
  const canConfirm = !pending && till.problem === null && (!isCash || cashSufficient);

  const handleConfirmClick = () => {
    if (requiresReason && reason.trim() === "") {
      setReasonInvalid(true);
      reasonRef.current?.focus();
      return;
    }
    onConfirm();
  };

  return (
    <Dialog open={open} onOpenChange={(val) => { if (!val && !pending) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold tracking-[-0.02em]">{t("Admin.Counter.confirmSaleTitle")}</DialogTitle>
          <DialogDescription>
            {t("Admin.Counter.confirmSaleDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Total Amount Display */}
          <div className="rounded-2xl bg-muted p-5 text-center">
            {(lineDiscounts > 0 || saleDiscount > 0) && (
              <dl className="mb-3 space-y-1 border-b border-input pb-3 text-sm text-muted-foreground">
                {lineDiscounts > 0 && (
                  <div className="flex justify-between gap-3"><dt>{t("Admin.Counter.lineDiscountsTotal")}</dt><dd className="tabular">−{formatAzn(lineDiscounts)}</dd></div>
                )}
                {saleDiscount > 0 && (
                  <div className="flex justify-between gap-3"><dt>{t("Admin.Counter.saleDiscount")}</dt><dd className="tabular">−{formatAzn(saleDiscount)}</dd></div>
                )}
              </dl>
            )}
            <span className="text-sm text-muted-foreground">{t("Admin.Counter.finalAmount")}</span>
            <p className="tabular mt-1 text-[32px] font-semibold leading-tight tracking-[-0.02em] text-ink">
              {totalAmount.toFixed(2)} <span className="text-lg font-medium text-muted-foreground">AZN</span>
            </p>
          </div>

          {/* What the sale is paid with (S6): one line per leg, and who owes the debt part. */}
          <div>
            <span className="mb-1.5 block text-sm font-medium text-ink">
              {t("Admin.Counter.paymentMethodLabel")}
            </span>
            <ul className="divide-y divide-border rounded-[12px] border border-border px-3 text-sm">
              {till.legs.map((l) => (
                <li key={l.method} className="flex justify-between py-2.5">
                  <span>{t(LEG_LABEL_KEYS[l.method])}</span>
                  <span className="tabular-nums font-semibold text-ink">{l.amount.toFixed(2)} AZN</span>
                </li>
              ))}
              {till.customer && till.debtAmount > 0 && (
                <li className="py-2.5 text-muted-foreground">
                  {t("Admin.Counter.debtOn").replace("{name}", till.customer.name).replace("{phone}", till.customer.phone)}
                </li>
              )}
            </ul>
          </div>

          {/* Cash Change Calculator */}
          {isCash && (
            <div className="space-y-3 rounded-[12px] border border-border p-3.5">
              <div>
                <label htmlFor="tendered-amount-modal" className="block text-sm font-medium text-ink">
                  {t("Admin.Counter.tenderedCashLabel")}
                </label>
                <input
                  id="tendered-amount-modal"
                  type="number"
                  step="0.01"
                  min="0"
                  autoFocus
                  disabled={pending}
                  value={tenderedAmount}
                  onChange={(e) => onTenderedAmountChange(e.target.value)}
                  placeholder="0.00"
                  className="mt-1.5 h-14 w-full rounded-[10px] border border-input bg-background px-3 text-xl font-semibold tabular-nums text-ink focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              {/* Quick Preset Buttons */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {quickSuggestions.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={pending}
                    onClick={() => onTenderedAmountChange(amt.toFixed(2))}
                    className={`d-press min-h-12 rounded-[10px] border px-2 text-sm font-semibold tabular-nums text-ink hover:bg-muted ${tenderedAmount === amt.toFixed(2) ? "border-2 border-foreground" : "border-input bg-background"}`}
                  >
                    {amt === totalAmount ? t("Admin.Counter.exactAmount").replace("{amount}", amt.toFixed(2)) : `${amt} AZN`}
                  </button>
                ))}
              </div>

              {/* Dynamic Change Due Display */}
              {hasTendered ? (
                <div
                  className={`rounded-[10px] p-3 transition-colors duration-[220ms] ${
                    isSufficient ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
                  }`}
                >
                  {isSufficient ? (
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">{t("Admin.Counter.changeDueLabel")}</span>
                      <span key={changeDue} className="d-pop text-2xl font-semibold tabular-nums">{changeDue.toFixed(2)} AZN</span>
                    </div>
                  ) : (
                    <p className="text-xs font-medium">
                      {t("Admin.Counter.insufficientTender").replace("{tendered}", tenderedNum.toFixed(2)).replace("{total}", totalAmount.toFixed(2))}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("Admin.Counter.enterTenderedPrompt")}
                </p>
              )}
            </div>
          )}

          {till.choice === "card" && (
            <div className="rounded-[12px] bg-muted p-3.5 text-sm text-text-2">
              {t("Admin.Counter.cardInstructions").replace("{amount}", totalAmount.toFixed(2))}
            </div>
          )}

          {till.choice === "card_to_card" && (
            <div className="rounded-[12px] bg-muted p-3.5 text-sm text-text-2">
              {t("Admin.Counter.cardToCardInstructions").replace("{amount}", totalAmount.toFixed(2))}
              {till.cardToCardLabel && <span className="mt-1 block font-semibold text-foreground">{till.cardToCardLabel}</span>}
            </div>
          )}

          {requiresReason && (
            <div className="space-y-2.5 rounded-[12px] border border-amber-300/60 bg-amber-50/50 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/5">
              <Notice tone="warning" role={undefined}>
                {t("Admin.Counter.zeroSaleOwnerWarning")}
              </Notice>
              <div className="space-y-1">
                <label htmlFor={reasonId} className="block text-sm font-medium text-ink">
                  {t("Admin.Counter.zeroSaleReasonLabel")}
                  <span aria-hidden="true" className="ml-0.5 text-destructive">*</span>
                </label>
                <p id={reasonHintId} className="text-xs text-muted-foreground">
                  {t("Admin.Counter.zeroSaleReasonHint")}
                </p>
                <textarea
                  ref={reasonRef}
                  id={reasonId}
                  rows={2}
                  maxLength={500}
                  required
                  disabled={pending}
                  value={reason}
                  aria-invalid={reasonInvalid || undefined}
                  aria-describedby={reasonInvalid ? `${reasonHintId} ${reasonErrId}` : reasonHintId}
                  placeholder={t("Admin.Counter.zeroSaleReasonPlaceholder")}
                  onChange={(e) => {
                    const next = e.target.value;
                    setReasonEdited(true);
                    onReasonChange(next);
                    if (reasonInvalid && next.trim() !== "") setReasonInvalid(false);
                  }}
                  onBlur={() => {
                    if (reasonEdited && reason.trim() === "") setReasonInvalid(true);
                  }}
                  className="w-full rounded-[10px] border border-input bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50 aria-[invalid=true]:border-destructive"
                />
                {reasonInvalid && (
                  <p id={reasonErrId} className="text-xs text-destructive">
                    {t("Admin.Counter.zeroSaleNoteRequired")}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className="d-press min-h-12 rounded-[10px] border border-input bg-background px-5 text-sm font-medium text-ink hover:bg-muted disabled:opacity-50"
          >
            {t("Admin.Counter.cancel")}
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirmClick}
            className={dButtonVariants({ size: "lg" })}
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            {t("Admin.Counter.confirmAndComplete")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
