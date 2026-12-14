import { cn } from "@/lib/utils";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";
import { formatDateTime } from "@/lib/format-date";

interface PlatformNotification {
  id: string;
  content: string;
  created_at: string;
  is_read: boolean;
}

interface NotificationsResponse {
  data: PlatformNotification[];
  unread_count: number;
}

export function PlatformSection() {
  const { t } = useI18n();
  const [notifications, setNotifications] = useState<PlatformNotification[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const fetchNotifications = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await userFetch(apiUrl("/platform/notifications"));
      if (!res.ok) {
        setFailed(true);
        return;
      }
      const json: NotificationsResponse = await res.json();
      setNotifications(json.data ?? []);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const markAsRead = async (notificationId: string) => {
    try {
      const res = await userFetch(apiUrl(`/platform/notifications/${notificationId}/read`), {
        method: "POST",
      });
      if (res.ok) {
        setNotifications((prev) =>
          prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n))
        );
      }
    } catch {
      // Silently fail for mark-as-read
    }
  };

  // If request failed, omit the section completely
  if (failed) return null;
  if (loading) return null;
  if (notifications.length === 0) return null;

  return (
    <section className="space-y-3" aria-labelledby="platform-heading">
      <h2 id="platform-heading" className="text-lg font-semibold tracking-[-0.02em] text-ink">
        {t("Notifications.platformTitle")}
      </h2>
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {notifications.map((notification) => (
          <article
            key={notification.id}
            className={cn("px-4 py-3.5 transition-colors duration-[120ms] md:px-5", !notification.is_read && "bg-primary/5")}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  {!notification.is_read && (
                    <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary" />
                  )}
                  <time className="text-xs text-muted-foreground" dateTime={notification.created_at}>
                    {formatDateTime(notification.created_at)}
                  </time>
                </div>
                <p className={cn("text-sm", notification.is_read ? "text-text-2" : "font-medium text-ink")}>{notification.content}</p>
              </div>

              {!notification.is_read && (
                <button
                  type="button"
                  onClick={() => markAsRead(notification.id)}
                  className="d-press inline-flex min-h-11 shrink-0 items-center rounded-[10px] border border-input px-3 text-xs font-medium text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9"
                  aria-label={t("Notifications.markRead")}
                >
                  {t("Notifications.markRead")}
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
