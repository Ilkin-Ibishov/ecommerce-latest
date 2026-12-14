import { cn } from "@/lib/utils";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * Design D price (Product board): each digit is a column that rolls to its new value when the price
 * changes. Screen readers get the whole price once; the columns are decoration.
 */
export function PriceRoll({ value, currency = "AZN", className }: { value: number; currency?: string; className?: string }) {
  const text = value.toFixed(2);
  const chars = text.split("");
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 font-semibold tabular-nums", className)}>
      <span className="sr-only">{`${text} ${currency}`}</span>
      <span aria-hidden className="inline-flex h-[1.2em] overflow-hidden leading-[1.2em]">
        {chars.map((ch, i) => {
          const key = chars.length - i;
          if (!/\d/.test(ch)) return <span key={key}>{ch}</span>;
          return (
            <span key={key} className="inline-block h-[1.2em]">
              <span
                className="flex flex-col transition-transform duration-[420ms] ease-(--ease-d) motion-reduce:transition-none"
                style={{ transform: `translateY(${-1.2 * Number(ch)}em)` }}
              >
                {DIGITS.map((d) => <span key={d} className="h-[1.2em]">{d}</span>)}
              </span>
            </span>
          );
        })}
      </span>
      <span aria-hidden className="text-[0.56em] font-medium text-muted-foreground">{currency}</span>
    </span>
  );
}
