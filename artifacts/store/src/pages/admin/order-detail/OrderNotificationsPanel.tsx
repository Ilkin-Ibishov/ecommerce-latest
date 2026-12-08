import { useI18n } from "@/lib/i18n/context";
import { NOTIF_STATUS_COLORS, NOTIF_TYPE_KEY_MAP } from "./constants";
import type { useOrderNotifications } from "./useOrderNotifications";
import { formatDateTime } from "@/lib/format-date";

export function OrderNotificationsPanel({ notif }: { notif: ReturnType<typeof useOrderNotifications> }) {
  const { t, locale } = useI18n();
  const {
    notifications, notifsOpen, setNotifsOpen, retryingNotifId, testPhone, setTestPhone,
    testSending, testResult, handleRetryNotification, handleTestSend,
  } = notif;
  const getNotifTypeLabel = (type: string) => {
    const key = NOTIF_TYPE_KEY_MAP[type];
    return key ? t(`Admin.OrderDetail.${key}`) : type;
  };
  return (
      <div className="bg-card border border-border rounded-xl overflow-hidden no-print">
        <button
          type="button"
          aria-expanded={notifsOpen}
          aria-controls="order-notifications-panel"
          onClick={() => setNotifsOpen((v) => !v)}
          className="w-full flex items-center justify-between px-5 py-4 text-sm font-semibold hover:bg-muted/30 transition"
        >
          <span className="flex items-center gap-2">
            <span>📱 {t("Admin.OrderDetail.sectionNotifications")}</span>
            {notifications.length > 0 && (
              <span className="text-xs font-normal px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                {notifications.length}
              </span>
            )}
          </span>
          <span aria-hidden="true" className="text-muted-foreground">{notifsOpen ? "▲" : "▼"}</span>
        </button>

        {notifsOpen && (
          <div id="order-notifications-panel" className="border-t border-border px-5 py-4 space-y-3">
            {notifications.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("Admin.OrderDetail.noNotifications")}</p>
            ) : (
              <div className="space-y-2">
                {notifications.map((n) => (
                  <div key={n.id} className="flex flex-wrap items-start gap-2 text-xs py-2 border-b border-border last:border-0">
                    <span className="font-mono text-muted-foreground">{formatDateTime(n.created_at)}</span>
                    <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{["whatsapp", "sms", "email"].includes(n.channel) ? t(`Admin.OrderDetail.channel_${n.channel}`) : n.channel}</span>
                    <span className="text-muted-foreground">{getNotifTypeLabel(n.type)}</span>
                    <span className={`px-1.5 py-0.5 rounded font-semibold ${NOTIF_STATUS_COLORS[n.status] ?? "bg-gray-500/20 text-gray-400"}`}>
                      {t(`Admin.OrderDetail.notifStatus_${n.status}`) === `Admin.OrderDetail.notifStatus_${n.status}` ? n.status : t(`Admin.OrderDetail.notifStatus_${n.status}`)}
                    </span>
                    {n.error_message && (
                      <span className="text-red-400 truncate max-w-xs" title={n.error_message}>{n.error_message}</span>
                    )}
                    {n.status === "failed" && (
                      <button
                        type="button"
                        disabled={retryingNotifId === n.id}
                        onClick={() => void handleRetryNotification(n.id)}
                        className="ml-auto px-2 py-0.5 rounded bg-primary/10 text-primary text-xs hover:bg-primary/20 transition shrink-0 disabled:opacity-50"
                      >
                        {retryingNotifId === n.id ? "…" : t("Admin.Common.retry")}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Test message sender */}
            <div className="pt-2 border-t border-border">
              <p className="text-xs text-muted-foreground mb-2">{t("Admin.OrderDetail.testMessage")}</p>
              <div className="flex gap-2">
                <input
                  type="tel"
                  placeholder="+994501234567"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <button
                  onClick={handleTestSend}
                  disabled={testSending || !testPhone}
                  className="px-4 py-1.5 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition disabled:opacity-50"
                >
                  {testSending ? "…" : t("Admin.OrderDetail.send")}
                </button>
              </div>
              {testResult && (
                <p className={`text-xs mt-1 ${testResult.startsWith("✓") ? "text-green-500" : "text-red-500"}`}>
                  {testResult}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
  );
}
