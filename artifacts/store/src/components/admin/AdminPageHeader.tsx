import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface AdminPageHeaderProps {
  /** The page name, rendered as the page's <h1>. */
  title: ReactNode;
  /** One calm grey line under the title (what the page is for, a count, the period). */
  subtitle?: ReactNode;
  /** Buttons or links on the right (wrap under the title on phones). Main action last. */
  actions?: ReactNode;
  className?: string;
}

/** Design D page header: large ink title, grey subtitle, actions aligned to the title's baseline. */
export function AdminPageHeader({ title, subtitle, actions, className }: AdminPageHeaderProps) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-x-4 gap-y-3", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-ink md:text-[30px]">{title}</h1>
        {subtitle && <p className="text-[15px] text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  );
}
