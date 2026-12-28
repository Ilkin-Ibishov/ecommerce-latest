import { cn } from "@/lib/utils";
import { formatAmount } from "@/lib/format-money";
import { RollingNumber } from "@/components/ui/rolling-number";

/** Design D price (Product board): the amount rolls digit by digit when it changes, then a small currency. */
export function PriceRoll({ value, currency = "AZN", className }: { value: number; currency?: string; className?: string }) {
  const text = formatAmount(value);
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 font-semibold tabular-nums", className)}>
      <RollingNumber text={text} label={`${text} ${currency}`} />
      <span aria-hidden className="text-[0.56em] font-medium text-muted-foreground">{currency}</span>
    </span>
  );
}
