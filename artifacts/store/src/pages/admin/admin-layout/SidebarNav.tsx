import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { activeNavHref, groupNavItems, visibleNavItems } from "./nav";

/**
 * The grouped menu. On tablets and desktops it is the sidebar list (active item: ink bar and a
 * grey pill that slides to the new item); on phones, inside the "More" sheet, each group is a
 * white card of 48 px rows. Notifications carry the unread count as a small red badge.
 */
export function SidebarNav({ userRole, location, inboxCount }: { userRole: string | null; location: string; inboxCount: number }) {
  const { t } = useI18n();
  const items = visibleNavItems(userRole);
  const active = activeNavHref(location, items);
  return (
    <nav aria-label={t("Admin.Layout.adminPanel")} className="flex flex-col gap-3 md:gap-0.5">
      {groupNavItems(items).map((group) => (
        <div key={group.id} className="flex flex-col">
          {group.labelKey && (
            <span className="px-1 pb-1.5 text-xs font-semibold text-muted-foreground md:px-2.5 md:pb-1 md:pt-3 md:font-medium md:text-subtle">
              {t(group.labelKey)}
            </span>
          )}
          <ul className="flex flex-col overflow-hidden rounded-2xl bg-card max-md:divide-y max-md:divide-border md:gap-px md:overflow-visible md:rounded-none md:bg-transparent">
            {group.items.map(({ href, labelKey, icon: Icon }) => {
              const isActive = href === active;
              return (
                <li key={href} className="relative">
                  <Link
                    href={href}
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
                    <span className="relative min-w-0 flex-1 truncate">{t(labelKey)}</span>
                    {href === "/admin/notifications" && inboxCount > 0 && (
                      <span className="d-pop relative min-w-5 rounded-full bg-destructive px-1.5 text-center text-[11px] font-semibold leading-5 text-white tabular-nums">
                        {inboxCount > 99 ? "99+" : inboxCount}
                      </span>
                    )}
                    <ChevronRight size={16} aria-hidden="true" className="relative shrink-0 text-muted-foreground md:hidden" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
