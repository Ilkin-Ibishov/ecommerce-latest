import { cn } from "@/lib/utils";

/** One figure tile of the inventory summary: label, big number in its tone, one line of help. */
export function SummaryCard({ label, value, color, sub, index = 0 }: {
  label: string; value: number; color: string; sub?: string; index?: number;
}) {
  return (
    <div
      className="d-rise flex flex-col gap-1 rounded-2xl bg-secondary p-4 sm:p-5"
      style={{ "--i": index } as React.CSSProperties}
    >
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className={cn("text-[28px] font-semibold leading-tight tracking-[-0.02em] tabular-nums", color)}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
