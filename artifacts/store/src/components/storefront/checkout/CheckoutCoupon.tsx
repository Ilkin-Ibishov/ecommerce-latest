import { CheckCircle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";

interface CheckoutCouponProps {
  applied: boolean;
  code: string;
  discount: number;
  error: string;
  loading: boolean;
  onCodeChange: (code: string) => void;
  onApply: () => void;
  onRemove: () => void;
}

/** Coupon row inside the order summary: one field and "Apply", or the applied code with "Remove". */
export function CheckoutCoupon({ applied, code, discount, error, loading, onCodeChange, onApply, onRemove }: CheckoutCouponProps) {
  const { t } = useI18n();

  if (applied) {
    return (
      <div className="d-fade flex items-center gap-2">
        <div className="flex min-h-11 flex-1 items-center gap-2 rounded-[10px] bg-background px-3 text-sm text-success ring-1 ring-inset ring-border">
          <CheckCircle size={16} aria-hidden="true" className="shrink-0" />
          <span className="font-semibold tracking-wide">{code}</span>
          <span className="tabular text-xs text-muted-foreground">-{formatAzn(discount)}</span>
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="d-press h-11 rounded-[10px] border border-input bg-background px-4 text-sm font-medium text-ink hover:border-destructive hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("Checkout.remove")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-2">
        <label htmlFor="checkout-coupon" className="sr-only">{t("Checkout.promoCode")}</label>
        <input
          id="checkout-coupon"
          type="text"
          value={code}
          onChange={(e) => onCodeChange(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); onApply(); }
          }}
          placeholder={t("Checkout.enterCode")}
          maxLength={50}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "checkout-coupon-error" : undefined}
          className="h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-background px-3 text-[15px] uppercase tracking-wide text-ink placeholder:text-subtle focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 aria-[invalid=true]:border-destructive"
        />
        <button
          type="button"
          onClick={onApply}
          disabled={loading || !code.trim()}
          className="d-press h-11 rounded-[10px] border border-input bg-background px-4 text-sm font-medium text-ink hover:bg-secondary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {loading ? "…" : t("Checkout.apply")}
        </button>
      </div>
      {error && <p id="checkout-coupon-error" className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
