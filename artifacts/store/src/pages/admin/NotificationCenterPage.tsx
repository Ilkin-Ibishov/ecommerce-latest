import { CheckCheck } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";
import type { InboxResponse } from "@/components/admin/notifications/types";
import { NeedsYouSection } from "@/components/admin/notifications/NeedsYouSection";
import { HappenedSection } from "@/components/admin/notifications/HappenedSection";
import { PlatformSection } from "@/components/admin/notifications/PlatformSection";

import { dButtonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
export default function NotificationCenterPage() {
  const { t } = useI18n();
  const [data, setData] = useState<InboxResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markingSeen, setMarkingSeen] = useState(false);

  const fetchInbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await userFetch(apiUrl("/admin/inbox"));
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json: InboxResponse = await res.json();
      setData(json);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInbox();
  }, [fetchInbox]);

  const handleMarkSeen = async () => {
    setMarkingSeen(true);
    try {
      // The marker is the time of the newest event shown, so the database clock decides
      // what counts as seen, not this browser's or the API host's.
      const times = (data?.events ?? []).map((e) => new Date(e.time).getTime());
      const seen_through = times.length ? new Date(Math.max(...times)).toISOString() : undefined;
      const res = await userFetch(apiUrl("/admin/inbox/seen"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seen_through }),
      });
      if (res.ok) {
        window.dispatchEvent(new Event("admin-inbox-changed"));
        await fetchInbox();
      }
    } catch {
      // Ignore
    } finally {
      setMarkingSeen(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6 md:space-y-8">
      <AdminPageHeader
        title={t("Notifications.title")}
        subtitle={t("Admin.SellUi.notificationsSubtitle")}
        actions={data?.events && data.events.length > 0 ? (
          <button type="button" onClick={handleMarkSeen} disabled={markingSeen} className={dButtonVariants({ variant: "outline" })}>
            <CheckCheck className="size-4" aria-hidden="true" />
            {t("Notifications.markAllSeen")}
          </button>
        ) : undefined}
      />

      {loading && (
        <div role="status" aria-label={t("Admin.Common.loading")} className="space-y-3">
          <Skeleton className="h-16 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      )}

      {error && !loading && (
        <div role="alert" className="rounded-[10px] bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {!loading && !error && data && (
        <div className="space-y-8">
          <NeedsYouSection items={data.needs_you} />
          {data.events !== null && (
            <HappenedSection events={data.events} />
          )}
          <PlatformSection />
        </div>
      )}
    </div>
  );
}
