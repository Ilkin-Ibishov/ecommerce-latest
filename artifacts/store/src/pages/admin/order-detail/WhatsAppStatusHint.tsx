import { useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Notice } from "@/components/ui/notice";
import { whatsAppHintKind, type WhatsAppSender } from "./whatsapp-hint";

/** Owner only (GET /admin/settings/whatsapp is OWNER); staff see the text without the sender line. */
function useWhatsAppSender(): WhatsAppSender {
  const { isOwner, loading } = useAdminRole();
  const [sender, setSender] = useState<WhatsAppSender>(null);
  useEffect(() => {
    if (loading || !isOwner) return;
    let alive = true;
    Promise.resolve()
      .then(() => adminFetch(apiUrl("/admin/settings/whatsapp")))
      .then((r) => (r?.ok ? r.json() : null))
      .then((s: { configured?: boolean; platform_fallback?: boolean } | null) => {
        if (!alive || !s) return;
        setSender(s.configured ? "own" : s.platform_fallback ? "platform" : "none");
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [isOwner, loading]);
  return sender;
}

export function WhatsAppStatusHint({ order, newStatus, shippedLabel }: {
  order: { status: string; customer_phone?: string | null };
  newStatus: string;
  shippedLabel: string;
}) {
  const { t } = useI18n();
  const sender = useWhatsAppSender();
  const kind = whatsAppHintKind({
    currentStatus: order.status, newStatus, hasPhone: Boolean(order.customer_phone), sender,
  });
  const settingsLink = (
    <Link href="/admin/settings?tab=identity" className="font-medium underline underline-offset-4">
      {t("Admin.OrderDetail.waOpenSettings")}
    </Link>
  );

  if (kind === "rule" || kind === "noMessageStep") {
    const key = kind === "rule" ? "Admin.OrderDetail.waRule" : "Admin.OrderDetail.waNoMessageStep";
    return <p className="text-xs text-muted-foreground">{t(key).replace("{status}", shippedLabel)}</p>;
  }
  if (kind === "noPhone") return <Notice tone="warning" role={undefined}>{t("Admin.OrderDetail.waNoPhone")}</Notice>;
  if (kind === "notConnected") {
    return (
      <Notice tone="warning" role={undefined}>
        <span>{t("Admin.OrderDetail.waNotConnected")} {settingsLink}</span>
      </Notice>
    );
  }
  return (
    <Notice tone="info" role={undefined}>
      <span>
        {t("Admin.OrderDetail.waWillSend")}
        {sender === "platform" && <> {t("Admin.OrderDetail.waPlatformSender")} {settingsLink}</>}
      </span>
    </Notice>
  );
}
