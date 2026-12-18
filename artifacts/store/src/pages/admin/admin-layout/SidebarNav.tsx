import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { activeRoute, moduleHref, visibleModules, type NavModule } from "./modules";
import { mobileTabKeys } from "./nav-actions";
import { useNeedsYouCounts } from "./useNeedsYouCounts";

/**
 * The module menu. Tablet and desktop: a flat list of modules (active one: ink bar and a grey pill that slides to
 * the new item) with Settings pinned below a gap. Phone, inside the "More" sheet: white-card rows of 48 px or
 * more, one per module that is not on the bottom bar, each with its tabs as a subtitle; Settings last.
 */
export function SidebarNav({ userRole, location }: { userRole: string | null; location: string }) {
  const { t } = useI18n();
  const counts = useNeedsYouCounts();
  const modules = visibleModules(userRole);
  const active = activeRoute(location, modules)?.module.key;
  const onBar = mobileTabKeys(userRole);

  const row = (module: NavModule) => {
    const isActive = module.key === active;
    const Icon = module.icon;
    const count = module.badge ? counts[module.badge] ?? 0 : 0;
    const subtitle = module.tabs.length > 1 ? module.tabs.map((tab) => t(tab.labelKey)).join(" · ") : "";
    return (
      <li key={module.key} className={cn("relative", !module.pinned && onBar.includes(module.key) && "max-md:hidden")}>
        <Link
          href={moduleHref(module)}
          aria-current={isActive ? "page" : undefined}
          className={cn(
            "group/nav relative flex items-center gap-3 px-3.5 text-[15px] text-ink outline-none transition-colors duration-(--d-touch) ease-d",
            "min-h-12 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            "md:min-h-9 md:gap-2.5 md:rounded-[10px] md:px-2.5 md:text-sm md:hover:bg-muted",
            isActive ? "font-semibold" : "md:text-text-2",
          )}
        >
          {isActive && (
            <motion.span
              layoutId="admin-nav-active"
              aria-hidden="true"
              transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
              className="absolute inset-0 bg-secondary md:rounded-[10px]"
            >
              <span className="absolute -left-3 top-2 bottom-2 hidden w-[3px] rounded-r-[3px] bg-foreground md:block" />
            </motion.span>
          )}
          <Icon
            size={18}
            strokeWidth={1.8}
            aria-hidden="true"
            className={cn("relative shrink-0", isActive ? "text-ink" : "text-muted-foreground group-hover/nav:text-ink")}
          />
          <span className="relative flex min-w-0 flex-1 flex-col">
            <span className="truncate">{t(module.labelKey)}</span>
            {subtitle && <span className="truncate text-xs font-normal text-muted-foreground md:hidden">{subtitle}</span>}
          </span>
          {count > 0 && (
            <span className="d-pop relative min-w-5 rounded-full bg-destructive px-1.5 text-center text-[11px] font-semibold leading-5 text-white tabular-nums">
              {count > 99 ? "99+" : count}
            </span>
          )}
          <ChevronRight size={16} aria-hidden="true" className="relative shrink-0 text-muted-foreground md:hidden" />
        </Link>
      </li>
    );
  };

  const list = "flex flex-col overflow-hidden rounded-2xl bg-card max-md:divide-y max-md:divide-border md:gap-px md:overflow-visible md:rounded-none md:bg-transparent";
  return (
    <nav aria-label={t("Admin.Layout.adminPanel")} className="flex min-h-full flex-col gap-3 md:gap-0.5">
      <ul className={list}>{modules.filter((m) => !m.pinned).map(row)}</ul>
      <ul className={cn(list, "md:mt-auto")}>{modules.filter((m) => m.pinned).map(row)}</ul>
    </nav>
  );
}
