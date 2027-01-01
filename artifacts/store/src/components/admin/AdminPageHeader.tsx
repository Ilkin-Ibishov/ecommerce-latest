import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { ModuleChromeContext } from "@/components/admin/module-chrome-context";

/** The page h1 style, shared with the module header (one title style for every admin page). */
export const PAGE_TITLE_CLASS = "text-[26px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[32px]";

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
  /**
   * Classes for the actions' box, e.g. `max-md:hidden` when the page's actions exist only from tablet up. Hide
   * the box here, not an element inside it: an empty box on a phone still adds the header's 16 px gap.
   */
  actionsClassName?: string;
  className?: string;
}

/**
 * The one design D admin page header: optional back link, 26 px ink title (32 px from tablet) with an
 * optional badge, one plain-words line under it, and the page actions. On a phone the actions drop under
 * the title and wrap; from tablet up they sit at the right, aligned to the title's baseline.
 */
export function AdminPageHeader({ title, subtitle, back, badge, actions, actionsClassName, className }: AdminPageHeaderProps) {
  const chrome = useContext(ModuleChromeContext);
  // NAV-1: the module header owns the title; this page only hands over its actions and subtitle.
  if (chrome.ownsTitle) {
    return (
      <>
        {actions && chrome.actionsSlot && createPortal(actions, chrome.actionsSlot)}
        {subtitle && chrome.subtitleSlot &&
          createPortal(<p className="max-w-2xl text-xs text-muted-foreground md:text-[13px]">{subtitle}</p>, chrome.subtitleSlot)}
      </>
    );
  }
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
          <h1 className={PAGE_TITLE_CLASS}>{title}</h1>
          {badge}
        </div>
        {subtitle && <p className="max-w-2xl text-sm text-muted-foreground md:text-[15px]">{subtitle}</p>}
      </div>
      {actions && <div className={cn("flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end", actionsClassName)}>{actions}</div>}
    </header>
  );
}
