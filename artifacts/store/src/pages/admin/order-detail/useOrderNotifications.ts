import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import type { Notification } from "./constants";

export function useOrderNotifications({
  id, saved, feeSaved, setError, apiError, enabled = true,
}: {
  id: string;
  /** S10: the message log is the owner's; a seller's page does not ask for it (it would answer 403). */
  enabled?: boolean;
  saved: boolean;
  feeSaved: boolean;
  setError: (message: string) => void;
  apiError: (code: unknown, fallback: string) => string;
}) {
  const { t } = useI18n();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notifsOpen, setNotifsOpen] = useState(false);
  const [retryingNotifId, setRetryingNotifId] = useState<string | null>(null);
  const [notifRefreshKey, setNotifRefreshKey] = useState(0);
  const [testPhone, setTestPhone] = useState("");
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState<string>("");
  useEffect(() => {
    if (!id || !enabled) return;
    adminFetch(apiUrl(`/admin/orders/${id}/notifications`))
      .then((r) => r.ok ? r.json() : [])
      .then(setNotifications)
      .catch(() => {});
  }, [id, enabled, saved, feeSaved, notifRefreshKey]);

  const handleRetryNotification = async (notifId: string) => {
    if (retryingNotifId) return;
    setRetryingNotifId(notifId);
    setError("");
    try {
      const res = await adminFetch(apiUrl(`/admin/notifications/${notifId}/retry`), {
        method: "POST",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(apiError(data.error, t("Admin.Common.error")));
      } else {
        setNotifRefreshKey((k) => k + 1);
      }
    } catch {
      setError(t("Admin.Common.networkError"));
    } finally {
      setRetryingNotifId(null);
    }
  };

  const handleTestSend = async () => {
    if (!testPhone) return;
    setTestSending(true); setTestResult("");
    try {
      const res = await adminFetch(apiUrl("/admin/whatsapp/test"), {
        method: "POST",
        body: JSON.stringify({ phone: testPhone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTestResult(`${t("Admin.Common.error")}: ${data.error ?? `HTTP ${res.status}`}`);
      } else {
        setTestResult(data.ok ? `✓ ${t("Admin.OrderDetail.sent")}` : `${t("Admin.Common.networkError")}: ${data.error ?? t("Admin.OrderDetail.unknownError")}`);
      }
    } catch {
      setTestResult(t("Admin.Common.networkError"));
    }
    setTestSending(false);
  };

  return {
    notifications, notifsOpen, setNotifsOpen, retryingNotifId, testPhone, setTestPhone,
    testSending, testResult, handleRetryNotification, handleTestSend,
  };
}
