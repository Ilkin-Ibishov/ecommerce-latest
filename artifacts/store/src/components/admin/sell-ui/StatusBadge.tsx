import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info" | "ink";

const TONES: Record<StatusTone, string> = {
  neutral: "bg-secondary text-ink",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-destructive/10 text-destructive",
  info: "bg-secondary text-muted-foreground",
  ink: "bg-foreground text-background",
};

/** Design D status pill: 6 px radius, tinted by tone, text stays readable (AA) on the tint. */
export function StatusBadge({
  tone = "neutral",
  children,
  className,
  dot = false,
  title,
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
  /** A small dot before the text, for live states such as "waiting". */
  dot?: boolean;
  /** Native tooltip, e.g. the raw action code behind a translated label. */
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold",
        TONES[tone],
        className,
      )}
    >
      {dot && <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
