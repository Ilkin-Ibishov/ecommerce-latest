import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface Props {
  title?: ReactNode;
  description?: ReactNode;
  /** A link or button on the right of the title. */
  action?: ReactNode;
  /** "card": white with a 1 px line (main content). "muted": grey field without a line (side panels). */
  tone?: "card" | "muted";
  id?: string;
  className?: string;
  children?: ReactNode;
  as?: "section" | "div";
  tabIndex?: number;
  "data-testid"?: string;
}

/** A 16 px-radius panel that groups one topic on a design D admin screen. */
export function DPanel({ title, description, action, tone = "card", id, className, children, as = "section", tabIndex, ...rest }: Props) {
  const Tag = as;
  return (
    <Tag
      id={id}
      tabIndex={tabIndex}
      data-testid={rest["data-testid"]}
      className={cn(
        "rounded-2xl p-4 sm:p-6",
        tone === "card" ? "border border-border bg-card" : "bg-muted",
        className,
      )}
    >
      {(title || action) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            {title && <h2 className="text-base font-semibold text-foreground">{title}</h2>}
            {description && <p className="text-[13px] leading-snug text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </Tag>
  );
}
