import { useI18n } from "@/lib/i18n/context";
import { NOTIF_TYPE_KEY_MAP } from "./constants";
import { notificationStatusTone } from "@/lib/design/tones";
import { Badge } from "@/components/ui/badge";
import type { useOrderNotifications } from "./useOrderNotifications";
import { formatDateTime } from "@/lib/format-date";
import { ChevronDown } from "lucide-react";

import { dButtonVariants } from "@/components/ui/button";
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
      <div className="rounded-2xl border border-border bg-card overflow-hidden no-print">
        <button
          type="button"
          aria-expanded={notifsOpen}
          aria-controls="order-notifications-panel"
          onClick={() => setNotifsOpen((v) => !v)}
          className="flex min-h-14 w-full items-center justify-between px-4 py-4 text-left text-base font-semibold tracking-[-0.01em] text-ink transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:px-6"
        >
          <span className="flex items-center gap-2">
            <span>{t("Admin.OrderDetail.sectionNotifications")}</span>
            {notifications.length > 0 && (
              <span className="tabular rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                {notifications.length}
              </span>
            )}
          </span>
          <ChevronDown aria-hidden="true" size={18} className={`text-muted-foreground transition-transform duration-[220ms] motion-reduce:transition-none ${notifsOpen ? "rotate-180" : ""}`} />
        </button>

        {notifsOpen && (
          <div id="order-notifications-panel" className="d-fade space-y-3 border-t border-border px-4 py-4 md:px-6">
            {notifications.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("Admin.OrderDetail.noNotifications")}</p>
            ) : (
              <div className="space-y-2">
                {notifications.map((n) => (
                  <div key={n.id} className="flex flex-wrap items-start gap-2 text-xs py-2 border-b border-border last:border-0">
                    <span className="font-mono text-muted-foreground">{formatDateTime(n.created_at)}</span>
                    <span className="rounded-md bg-secondary px-1.5 py-0.5 text-muted-foreground">{["whatsapp", "sms", "email"].includes(n.channel) ? t(`Admin.OrderDetail.channel_${n.channel}`) : n.channel}</span>
                    <span className="text-muted-foreground">{getNotifTypeLabel(n.type)}</span>
                    <Badge variant={notificationStatusTone(n.status)} className="px-1.5">
                      {t(`Admin.OrderDetail.notifStatus_${n.status}`) === `Admin.OrderDetail.notifStatus_${n.status}` ? n.status : t(`Admin.OrderDetail.notifStatus_${n.status}`)}
                    </Badge>
                    {n.error_message && (
                      <span className="text-destructive">{t("Admin.OrderDetail.notifNotSent")}</span>
                    )}
                    {n.status === "failed" && n.type !== "order_confirmed" && n.type !== "delivery_fee_set" && (
                      <button
                        type="button"
                        disabled={retryingNotifId === n.id}
                        onClick={() => void handleRetryNotification(n.id)}
                        className="ml-auto min-h-8 shrink-0 rounded-[10px] border border-input bg-background px-2.5 text-xs font-medium text-ink hover:bg-muted disabled:opacity-50"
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
                  className="tabular min-w-0 flex-1 h-11 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10"
                />
                <button
                  onClick={handleTestSend}
                  disabled={testSending || !testPhone}
                  className={dButtonVariants({ variant: "outline" })}
                >
                  {testSending ? "…" : t("Admin.OrderDetail.send")}
                </button>
              </div>
              {testResult && (
                <p className={`text-xs mt-1 ${testResult.startsWith("✓") ? "text-success" : "text-destructive"}`}>
                  {testResult}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
  );
}
