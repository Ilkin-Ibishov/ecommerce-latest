import { Link } from "wouter";
import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { dButtonVariants } from "@/components/ui/button";
import { PAGE_TITLE_CLASS } from "@/components/admin/AdminPageHeader";
import { ModuleTabs } from "./ModuleTabs";
import type { HeaderRoute } from "./module-chrome";
import { MODULES, routePath } from "./modules";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";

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
  const phone = usePhoneLayout();
  // The module's own first tab, before permissions hide any, so a seller's page name doesn't depend on what they see.
  const firstTab = tab.href === MODULES.find((m) => m.key === module.key)?.tabs[0]?.href;
  if (!own) return <div className="mb-4"><ModuleTabs module={module} active={tab} /></div>;
  const action = module.action && routePath(module.action.href) !== tab.href ? module.action : undefined;
  return (
    <header className="d-rise mb-4 space-y-2">
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end md:justify-between md:gap-x-4 md:gap-y-2 md:border-b md:border-border">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 md:contents">
          {/* #943 A7: a phone shows the page's own name ("Qaytarmalar"), not the module's, on every tab but the first.
              Wide screens keep the module name (it sits in the top bar beside the tabs). */}
          <h1 className={cn(PAGE_TITLE_CLASS, "md:sr-only")}>{t(phone && !firstTab ? tab.labelKey : module.labelKey)}</h1>
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end md:order-2 md:ml-auto md:pb-1.5">
            <div ref={setActionsSlot} className="contents" />
            {action && (
              <Link href={action.href} className={dButtonVariants({ size: "sm" })}>
                <Plus size={15} aria-hidden="true" /> {t(action.labelKey)}
              </Link>
            )}
          </div>
        </div>
        <div className="min-w-0 max-w-full md:order-1 md:-mb-px md:flex-none">
          <ModuleTabs module={module} active={tab} />
        </div>
      </div>
      <div ref={setSubtitleSlot} className="empty:hidden" />
    </header>
  );
}
