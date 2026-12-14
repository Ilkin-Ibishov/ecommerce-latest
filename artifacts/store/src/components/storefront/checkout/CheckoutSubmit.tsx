import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

export interface CheckoutSubmitProps {
  loading: boolean;
  /** Set for a copy of the button outside the form (the phone bar): it asks the form to submit itself. */
  onPress?: () => void;
  label: string;
  className?: string;
}

/**
 * The accent "place order" button. The form holds exactly one real submit button (in the summary); the
 * phone bar's copy passes `onPress`, which calls form.requestSubmit(), so validation runs the same way.
 * While the order is sent it shows a spinner and stays disabled.
 */
export function CheckoutSubmit({ loading, onPress, label, className }: CheckoutSubmitProps) {
  const { t } = useI18n();
  return (
    <button
      type={onPress ? "button" : "submit"}
      onClick={onPress}
      disabled={loading}
      aria-busy={loading || undefined}
      className={cn(
        "d-press flex h-14 w-full items-center justify-center gap-2.5 rounded-[10px] bg-primary px-5 text-base font-semibold text-primary-foreground",
        "hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-80",
        className,
      )}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground motion-reduce:animate-none"
        />
      )}
      <span className="tabular">{loading ? t("Checkout.placingOrder") : label}</span>
    </button>
  );
}
