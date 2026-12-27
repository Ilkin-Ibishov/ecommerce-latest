import { Link } from "wouter";
import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { dButtonVariants } from "@/components/ui/button";
import { PAGE_TITLE_CLASS } from "@/components/admin/AdminPageHeader";
import { ModuleTabs } from "./ModuleTabs";
import type { HeaderRoute } from "./module-chrome";
import { routePath } from "./modules";

/**
 * NAV-1 compact header: on a tab's own route, desktop places the module title in AdminTopBar
 * (keeping the semantic h1 screen-reader-accessible here while visible on phones) so tabs and
 * actions share one clean row. On deeper routes, only the tab row renders and the page owns its h1.
 */
export function ModuleHeader({ route, setActionsSlot, setSubtitleSlot }: {
  route: HeaderRoute;
  setActionsSlot: (el: HTMLElement | null) => void;
  setSubtitleSlot: (el: HTMLElement | null) => void;
}) {
  const { t } = useI18n();
  const { module, tab, own } = route;
  if (!own) return <div className="mb-4"><ModuleTabs module={module} active={tab} /></div>;
  const action = module.action && routePath(module.action.href) !== tab.href ? module.action : undefined;
  return (
    <header className="d-rise mb-4 space-y-2">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between xl:gap-4 xl:border-b xl:border-border">
        <div className="flex items-end justify-between gap-3 xl:contents">
          <h1 className={cn(PAGE_TITLE_CLASS, "md:sr-only")}>{t(module.labelKey)}</h1>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end xl:order-2 xl:pb-1.5">
            <div ref={setActionsSlot} className="contents" />
            {action && (
              <Link href={action.href} className={dButtonVariants({ size: "sm" })}>
                <Plus size={15} aria-hidden="true" /> {t(action.labelKey)}
              </Link>
            )}
          </div>
        </div>
        <div className="min-w-0 border-b border-border xl:order-1 xl:-mb-px xl:flex-1 xl:border-b-0">
          <ModuleTabs module={module} active={tab} borderless />
        </div>
      </div>
      <div ref={setSubtitleSlot} className="empty:hidden" />
    </header>
  );
}
