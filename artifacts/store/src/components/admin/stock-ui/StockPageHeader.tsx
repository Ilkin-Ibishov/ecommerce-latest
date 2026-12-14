import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  title: ReactNode;
  /** One plain-words line under the title: what the screen is for, or a count. */
  subtitle?: ReactNode;
  /** A "back" link above the title, for screens one level down. */
  back?: { href: string; label: string };
  /** Buttons on the right (desktop) or under the title (phone). Put the main action last. */
  actions?: ReactNode;
  className?: string;
}

/** Page title block of the design D admin: 26 px on phone, 32 px from tablet, one line of help. */
export function StockPageHeader({ title, subtitle, back, actions, className }: Props) {
  return (
    <header className={cn("d-rise flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between", className)}>
      <div className="min-w-0 space-y-1">
        {back && (
          <Link
            href={back.href}
            className="group inline-flex min-h-8 items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={14} aria-hidden="true" className="transition-transform duration-200 ease-d group-hover:-translate-x-0.5 motion-reduce:transition-none" />
            <span className="d-link">{back.label}</span>
          </Link>
        )}
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[32px]">{title}</h1>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
    </header>
  );
}
