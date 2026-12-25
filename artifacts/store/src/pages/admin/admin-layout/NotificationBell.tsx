import { Link } from "wouter";
import { Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { CountPill } from "@/components/ui/count-pill";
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
      <CountPill
        key={count}
        count={count}
        className="d-pop absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center px-1 text-[10px] leading-none text-destructive-foreground ring-2 ring-background md:-right-1 md:-top-1"
      />
    </Link>
  );
}
