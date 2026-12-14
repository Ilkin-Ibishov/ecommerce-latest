import { Link } from "wouter";
import { Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

/** Bell link to the notification center with the unread count (red, the one place red means "new"). */
export function NotificationBell({ count, active, className }: { count: number; active?: boolean; className?: string }) {
  const { t } = useI18n();
  const label = count > 0
    ? `${t("Admin.Nav.notifications")} · ${t("Admin.Shell.unread").replace("{count}", String(count))}`
    : t("Admin.Nav.notifications");
  return (
    <Link
      href="/admin/notifications"
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={cn(
        "d-press relative flex size-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring md:size-9",
        active && "bg-secondary text-ink",
        className,
      )}
    >
      <Bell size={18} strokeWidth={1.8} aria-hidden="true" />
      {count > 0 && (
        <span
          key={count}
          className="d-pop absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold tabular-nums text-destructive-foreground md:right-0.5 md:top-0.5"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
