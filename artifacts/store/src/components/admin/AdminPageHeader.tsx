import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AdminPageHeaderProps {
  /** The page name, rendered as the page's <h1>. */
  title: ReactNode;
  /** One calm grey line under the title (what the page is for, a count, the period). */
  subtitle?: ReactNode;
  /** A "back" link above the title, for screens one level down. */
  back?: { href: string; label: string; className?: string };
  /** A status badge next to the title. */
  badge?: ReactNode;
  /** Buttons or links on the right (under the title on a phone). Put the main action last. */
  actions?: ReactNode;
  className?: string;
}

/**
 * The one design D admin page header: optional back link, 26 px ink title (32 px from tablet) with an
 * optional badge, one plain-words line under it, and the page actions. On a phone the actions drop under
 * the title and wrap; from tablet up they sit at the right, aligned to the title's baseline.
 */
export function AdminPageHeader({ title, subtitle, back, badge, actions, className }: AdminPageHeaderProps) {
  return (
    <header className={cn("d-rise flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between", className)}>
      <div className="min-w-0 space-y-1">
        {back && (
          <Link
            href={back.href}
            className={cn(
              "group -ml-1 inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-1 text-[13px] text-muted-foreground hover:text-foreground",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              back.className,
            )}
          >
            <ArrowLeft size={14} aria-hidden="true" className="transition-transform duration-200 ease-d group-hover:-translate-x-0.5 motion-reduce:transition-none" />
            <span className="d-link">{back.label}</span>
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[32px]">{title}</h1>
          {badge}
        </div>
        {subtitle && <p className="max-w-2xl text-sm text-muted-foreground md:text-[15px]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">{actions}</div>}
    </header>
  );
}
