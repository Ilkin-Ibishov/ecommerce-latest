import { useId, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { D_PANEL, D_PANEL_HINT, D_PANEL_MUTED, D_PANEL_TITLE } from "@/lib/design/d-classes";

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode;
  description?: ReactNode;
  /** A link or button on the right of the title. */
  action?: ReactNode;
  /** "card": white with a 1 px line (main content). "muted": grey field without a line (side panels). */
  tone?: "card" | "muted";
  as?: "section" | "div";
  "data-testid"?: string;
}

/** A 16 px-radius panel that groups one topic on a design D screen; the title names the section. */
export function Panel({ title, description, action, tone = "card", as: Tag = "section", className, children, ...rest }: PanelProps) {
  const titleId = useId();
  return (
    <Tag
      aria-labelledby={title ? titleId : undefined}
      {...rest}
      className={cn(tone === "card" ? D_PANEL : D_PANEL_MUTED, className)}
    >
      {(title || action) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            {title && <h2 id={titleId} className={D_PANEL_TITLE}>{title}</h2>}
            {description && <p className={D_PANEL_HINT}>{description}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </Tag>
  );
}
