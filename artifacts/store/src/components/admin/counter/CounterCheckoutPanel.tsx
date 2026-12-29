import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { Outcome } from "./types";
import type { ReservedTake } from "./till-checks";
import { ReservedTakeConfirm } from "./ReservedTakeConfirm";
import { TillPaymentSection } from "./TillPaymentSection";
import type { TillPayment } from "./useTillPayment";

import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
export function CounterCheckoutPanel({
  priced,
  overridesLimits,
  discount,
  onDiscountChange,
  till,
  tenderedAmount,
  onTenderedAmountChange,
  hasValidCashTender,
  changeAmount,
  pending,
  outcome,
  hasLines,
  lookupBusy,
  onCompleteClick,
  onViewReceipt,
  onWithdraw,
  canDiscard,
  onDiscard,
  reservedTakes = [],
  reservedConfirmed = false,
  onReservedConfirmedChange = () => {},
  hasZeroLine = false,
  lineDiscountTooLarge = false,
}: {
  priced: { bundle_discount: number; total_amount: number };
  /** #541: discounts.override lifts the seller limits (0.00 line, debt over limit). */
  overridesLimits: boolean;
  discount: string;
  onDiscountChange: (val: string) => void;
  till: TillPayment;
  tenderedAmount: string;
  onTenderedAmountChange: (val: string) => void;
  hasValidCashTender: boolean;
  changeAmount: number;
  pending: boolean;
  outcome: Outcome | null;
  hasLines: boolean;
  lookupBusy?: boolean;
  onCompleteClick: () => void;
  onViewReceipt: (saleId: string) => void;
  onWithdraw: (saleId: string) => void;
  canDiscard?: boolean;
  onDiscard?: () => void;
  reservedTakes?: ReservedTake[];
  reservedConfirmed?: boolean;
  onReservedConfirmedChange?: (confirmed: boolean) => void;
  hasZeroLine?: boolean;
  /** A line discount is more than its line: Complete waits until the seller fixes it. */
  lineDiscountTooLarge?: boolean;
}) {
  const { t } = useI18n();
  const outcomeLine = useRef<HTMLParagraphElement>(null);
  // #821: a held sale opens no receipt, so on a phone its warning would stay below the fold once the lookup box takes
  // the page back to the top. This effect runs after the box's own.
  useEffect(() => {
    if (outcome?.kind === "needs_owner") outcomeLine.current?.scrollIntoView?.({ block: "center" });
  }, [outcome]);
  // Taking reserved units waits for the seller's confirm (S4 AC 13).
  const reservedBlocked = reservedTakes.length > 0 && !reservedConfirmed;
  // The message under the line covers a too large discount; the total it brings to 0.00 is not a 0.00 sale.
  const hasZeroAmount = hasLines && !lineDiscountTooLarge && (hasZeroLine || priced.total_amount <= 0);
  const zeroSaleBlocked = hasZeroAmount && (!overridesLimits || !till.allowZeroPriceSale);
  return (
    <section id="till-checkout" aria-label={t("Admin.SellUi.paymentTitle")} className="scroll-mt-20 space-y-4 rounded-2xl bg-muted p-4 md:p-5">
      {priced.bundle_discount > 0 && (
        <p className="flex justify-between text-sm">
          <span className="text-muted-foreground">{t("Admin.Counter.bundleDiscount")}</span>
          <span className="tabular text-ink">−{priced.bundle_discount.toFixed(2)}</span>
        </p>
      )}
      <label className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
        {t("Admin.Counter.ownerDiscountLabel")}
        <input
          type="number"
          min="0"
          step="0.01"
          inputMode="decimal"
          value={discount}
          disabled={pending}
          onChange={(e) => onDiscountChange(e.target.value)}
          className="tabular h-11 w-28 rounded-[10px] border border-input bg-background px-3 text-right text-base text-ink focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50 md:h-10 md:text-sm"
        />
      </label>
      <p className="flex items-baseline justify-between gap-3 border-t border-input pt-4 text-ink">
        <span className="text-base font-semibold">{t("Admin.Counter.total")}</span>
        <span key={priced.total_amount} className="d-pop tabular text-[28px] font-semibold leading-none tracking-[-0.02em] md:text-[32px]">
          {priced.total_amount.toFixed(2)} <span className="text-base font-medium text-muted-foreground">AZN</span>
        </span>
      </p>

      <TillPaymentSection till={till} total={priced.total_amount} overridesLimits={overridesLimits} disabled={pending} />

      {/* Cash Change Calculator */}
      {till.choice === "cash" && (
        <div className="d-fade space-y-2 rounded-[12px] bg-background p-3 text-sm">
          <label className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">{t("Admin.Counter.tenderedAmountLabel")}</span>
            <input
              type="number"
              step="0.01"
              min="0"
              disabled={pending}
              value={tenderedAmount}
              onChange={(e) => onTenderedAmountChange(e.target.value)}
              placeholder={priced.total_amount > 0 ? priced.total_amount.toFixed(2) : "0.00"}
              className="h-12 w-32 rounded-[10px] border border-input bg-background px-3 text-right text-lg font-semibold tabular-nums text-ink focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
            />
          </label>
          {tenderedAmount.trim() !== "" && (
            <p className="flex items-baseline justify-between gap-3 font-medium">
              <span className="text-muted-foreground">{t("Admin.Counter.changeLabel")}</span>
              <span className={`tabular-nums transition-colors duration-[220ms] ${hasValidCashTender ? "text-lg font-semibold text-ink" : "text-destructive"}`}>
                {hasValidCashTender ? `${changeAmount.toFixed(2)} AZN` : t("Admin.Counter.insufficientAmount")}
              </span>
            </p>
          )}
        </div>
      )}

      <ReservedTakeConfirm takes={reservedTakes} confirmed={reservedConfirmed} disabled={pending}
        onConfirmedChange={onReservedConfirmedChange} />

      {hasZeroAmount && (
        <Notice tone={!overridesLimits ? "danger" : till.allowZeroPriceSale ? "info" : "warning"}>
          {t(!overridesLimits ? "Admin.Counter.zeroSaleSellerBlocked" : till.allowZeroPriceSale ? "Admin.Counter.zeroSaleOwnerWarning" : "Admin.Counter.zeroSaleDisabledHint")}
        </Notice>
      )}

      <button
        type="button"
        onClick={onCompleteClick}
        disabled={!hasLines || lookupBusy || reservedBlocked || zeroSaleBlocked || lineDiscountTooLarge || till.problem !== null || (pending && outcome?.kind !== "error")}
        className={dButtonVariants({ size: "xl", className: "min-h-14 w-full rounded-[12px] px-4 md:text-lg" })}
      >
        {pending && outcome?.kind === "error" ? t("Admin.Counter.resend") : t("Admin.Counter.complete")}
      </button>

      {canDiscard && (
        <button
          type="button"
          onClick={onDiscard}
          className="d-press min-h-11 w-full rounded-[10px] border border-input bg-background text-sm font-medium text-ink hover:bg-secondary"
        >
          {t("Admin.Counter.startOver")}
        </button>
      )}

      {outcome && (
        <p
          ref={outcomeLine}
          role="status"
          className={`d-fade rounded-[10px] px-3 py-2.5 text-sm ${
            outcome.kind === "posted" ? "bg-success/10 text-success" : outcome.kind === "needs_owner" ? "bg-warning/10 text-warning-text" : "bg-destructive/10 text-destructive"
          }`}
        >
          {outcome.text}{" "}
          {outcome.kind === "posted" && outcome.saleId && (
            <button
              type="button"
              onClick={() => onViewReceipt(outcome.saleId!)}
              className="font-medium underline hover:opacity-80"
            >
              {t("Admin.Counter.viewReceipt")}
            </button>
          )}{" "}
          {outcome.withdrawable && outcome.saleId && (
            <button type="button" onClick={() => onWithdraw(outcome.saleId!)} className="font-medium underline hover:opacity-80">
              {t("Admin.Counter.withdrawSale")}
            </button>
          )}
        </p>
      )}
    </section>
  );
}
