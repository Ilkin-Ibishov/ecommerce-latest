import type { ReactNode } from "react";
import { Link } from "wouter";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Design D page header for the selling and money screens: a back link, the title with an optional badge,
 * one plain-words line under it, and the page actions. On a phone the actions drop under the title and
 * wrap; from tablet up they sit at the right, aligned to the title's baseline.
 */
export function SellPageHeader({
  title,
  subtitle,
  back,
  badge,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { href: string; label: string; className?: string };
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("d-fade flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-6", className)}>
      <div className="min-w-0 space-y-1.5">
        {back && (
          <Link
            href={back.href}
            className={cn(
              "-ml-1.5 inline-flex min-h-9 items-center gap-1 rounded-[10px] px-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              back.className,
            )}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            {back.label}
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-ink md:text-[32px] md:leading-tight">{title}</h1>
          {badge}
        </div>
        {subtitle && <p className="max-w-2xl text-sm text-muted-foreground md:text-[15px]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 md:shrink-0 md:justify-end">{actions}</div>}
    </header>
  );
}
