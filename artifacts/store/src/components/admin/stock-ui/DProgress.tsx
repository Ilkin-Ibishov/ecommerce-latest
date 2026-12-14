import { cn } from "@/lib/utils";

interface Props {
  /** 0–100. Values outside are clamped. */
  value: number;
  label: string;
  /** accent for progress the owner makes; danger and warning for limits. */
  tone?: "accent" | "danger" | "warning" | "ink";
  size?: "sm" | "md";
  className?: string;
}

const fill = {
  accent: "bg-primary",
  danger: "bg-destructive",
  warning: "bg-warning",
  ink: "bg-foreground",
} as const;

/** A rounded progress bar that grows to its value (transform only; off with reduced motion). */
export function DProgress({ value, label, tone = "accent", size = "md", className }: Props) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className={cn("w-full overflow-hidden rounded-full bg-secondary", size === "sm" ? "h-1.5" : "h-2", className)}
    >
      <div
        className={cn(
          "h-full w-full origin-left rounded-full transition-transform duration-500 ease-d motion-reduce:transition-none",
          fill[tone],
        )}
        style={{ transform: `scaleX(${pct / 100})` }}
      />
    </div>
  );
}
