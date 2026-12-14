import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A calm number tile: grey surface, small label, the figure in ink with tabular digits, an optional
 * one-line hint. `emphasis` makes the figure larger for the one number that matters most on a screen.
 */
export function StatTile({
  label,
  value,
  hint,
  emphasis = false,
  className,
  index = 0,
  ...rest
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  emphasis?: boolean;
  className?: string;
  /** Position in a row of tiles, for the 40 ms appear stagger. */
  index?: number;
  "data-testid"?: string;
}) {
  return (
    <div
      data-testid={rest["data-testid"]}
      className={cn("d-rise flex min-w-0 flex-col gap-1 rounded-2xl bg-muted p-4 md:p-5", className)}
      style={{ "--i": index } as CSSProperties}
    >
      <span className="text-sm text-muted-foreground">{label}</span>
      <span
        className={cn(
          "tabular font-semibold tracking-[-0.02em] text-ink",
          emphasis ? "text-[28px] leading-tight md:text-[32px]" : "text-xl md:text-2xl",
        )}
      >
        {value}
      </span>
      {hint && <span className="text-[13px] text-muted-foreground">{hint}</span>}
    </div>
  );
}
