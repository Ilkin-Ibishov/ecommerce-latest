import { useId } from "react";
import { Tag, ChevronDown, CheckCircle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAmount } from "@/lib/format-money";
import { cn } from "@/lib/utils";

export interface AppliedPromo {
  code: string;
  discount_amount: number;
  description?: string;
}

interface CartPromoProps {
  open: boolean;
  onToggle: () => void;
  code: string;
  onCodeChange: (code: string) => void;
  promo: AppliedPromo | null;
  error: string;
  loading: boolean;
  onApply: () => void;
  onClear: () => void;
}

/** The "Have a promo code?" fold in the cart sheet. It opens with a height fold, not a jump. */
export function CartPromo({ open, onToggle, code, onCodeChange, promo, error, loading, onApply, onClear }: CartPromoProps) {
  const { t } = useI18n();
  const panelId = useId();

  return (
    <div className="px-5 pt-2">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex min-h-11 w-full items-center gap-2 rounded-[10px] text-sm text-muted-foreground transition-colors duration-[120ms] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Tag size={14} aria-hidden="true" />
        <span className="flex-1 text-left">
          {promo ? (
            <span className="flex items-center gap-1.5 font-medium text-success">
              <CheckCircle size={14} aria-hidden="true" /> {t("CartDrawer.promoApplied")} <strong>{promo.code}</strong>
            </span>
          ) : t("CartDrawer.promoQuestion")}
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={cn("transition-transform duration-[220ms] ease-d motion-reduce:transition-none", open && "rotate-180")}
        />
      </button>

      <div
        id={panelId}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-[220ms] ease-d motion-reduce:transition-none",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
        inert={!open}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="space-y-1.5 pb-2 pt-1">
            <div className="flex gap-2">
              <input
                type="text"
                value={code}
                onChange={(e) => onCodeChange(e.target.value.toUpperCase())}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) onApply(); }}
                placeholder={t("CartDrawer.enterCode")}
                aria-label={t("Checkout.promoCode")}
                className="h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-background px-3 text-sm uppercase tracking-wider text-ink placeholder:text-subtle focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
              />
              {promo ? (
                <button
                  type="button"
                  onClick={onClear}
                  className="d-press h-11 rounded-[10px] border border-input px-4 text-sm font-medium text-ink hover:border-destructive hover:text-destructive"
                >
                  {t("CartDrawer.remove")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onApply}
                  disabled={loading || !code.trim()}
                  className="d-press h-11 rounded-[10px] border border-input bg-background px-4 text-sm font-medium text-ink hover:bg-muted disabled:opacity-50"
                >
                  {loading ? "…" : t("CartDrawer.apply")}
                </button>
              )}
            </div>
            {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
            {promo && (
              <p className="text-xs font-medium text-success">
                {t("StoreBuy.cart.promoSaved").replace("{amount}", formatAmount(promo.discount_amount))}
                {promo.description ? ` — ${promo.description}` : ""}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
