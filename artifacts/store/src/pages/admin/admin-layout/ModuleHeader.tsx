import { Link } from "wouter";
import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { dButtonVariants } from "@/components/ui/button";
import { PAGE_TITLE_CLASS } from "@/components/admin/AdminPageHeader";
import { ModuleTabs } from "./ModuleTabs";
import type { HeaderRoute } from "./module-chrome";
import { routePath } from "./modules";

/**
 * NAV-1: the module's title, main action and tab row. On a tab's own route it owns the h1 and gives the page two
 * slots (actions, subtitle); on a deeper route it is only the tab row and the page keeps its own h1.
 */
export function ModuleHeader({ route, setActionsSlot, setSubtitleSlot }: {
  route: HeaderRoute;
  setActionsSlot: (el: HTMLElement | null) => void;
  setSubtitleSlot: (el: HTMLElement | null) => void;
}) {
  const { t } = useI18n();
  const { module, tab, own } = route;
  if (!own) return <div className="mb-5"><ModuleTabs module={module} active={tab} /></div>;
  const action = module.action && routePath(module.action.href) !== tab.href ? module.action : undefined;
  return (
    <header className="d-rise mb-5 space-y-3 md:mb-6">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <h1 className={PAGE_TITLE_CLASS}>{t(module.labelKey)}</h1>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
          <div ref={setActionsSlot} className="contents" />
          {action && (
            <Link href={action.href} className={dButtonVariants()}>
              <Plus size={16} aria-hidden="true" /> {t(action.labelKey)}
            </Link>
          )}
        </div>
      </div>
      <ModuleTabs module={module} active={tab} />
      <div ref={setSubtitleSlot} className="empty:hidden" />
    </header>
  );
}
