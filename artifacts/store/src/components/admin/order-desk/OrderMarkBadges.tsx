import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { getOrderMarks, type OrderMarkRow } from "@/lib/queries/order-desk";
import { getOrderRecipientFlags } from "@/lib/queries/order-recipient";

/** Reads the S9 marks for the orders on screen; a failed read shows no marks rather than an error. */
export function useOrderMarks(orderIds: string[]): Map<string, OrderMarkRow> {
  const [marks, setMarks] = useState<Map<string, OrderMarkRow>>(new Map());
  const key = orderIds.join(",");
  useEffect(() => {
    let live = true;
    const ids = key ? key.split(",") : [];
    getOrderMarks(createClient(), ids)
      .then((m) => live && setMarks(m))
      .catch(() => live && setMarks(new Map()));
    return () => {
      live = false;
    };
  }, [key]);
  return marks;
}

/** #287: which orders on screen are gifts, and which hide their prices; a failed read shows no gift badges. */
export function useOrderGiftFlags(orderIds: string[]): Map<string, { hidePrices: boolean }> {
  const [flags, setFlags] = useState<Map<string, { hidePrices: boolean }>>(new Map());
  const key = orderIds.join(",");
  useEffect(() => {
    let live = true;
    const ids = key ? key.split(",") : [];
    getOrderRecipientFlags(createClient(), ids)
      .then((m) => live && setFlags(m))
      .catch(() => live && setFlags(new Map()));
    return () => {
      live = false;
    };
  }, [key]);
  return flags;
}

const BADGE = "inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold";

/** Small badges for an order: where it came from, no stock (#441), no answer, confirm again, paid, to collect. */
export function OrderMarkBadges({ mark, gift }: { mark: OrderMarkRow | undefined; gift?: { hidePrices: boolean } }) {
  const { t } = useI18n();
  const giftBadges = gift && (
    <>
      <span className={`${BADGE} bg-primary/10 text-primary`}>{t("Admin.GiftOrders.badge")}</span>
      {gift.hidePrices && <span className={`${BADGE} bg-secondary text-ink`}>{t("Admin.GiftOrders.badgeSurprise")}</span>}
    </>
  );
  if (!mark) return giftBadges ?? null;
  const toCollect = Number(mark.to_collect ?? 0);
  const paid = Number(mark.paid_by_transfer ?? 0) > 0;
  const short = Number(mark.short_units ?? 0);
  return (
    <>
      {giftBadges}
      {short > 0 && <span className={`${BADGE} bg-destructive/10 text-destructive`}>{t("Admin.OrderDesk.markShort").replace("{count}", String(short))}</span>}
      {mark.source === "phone" && <span className={`${BADGE} bg-secondary text-muted-foreground`}>{t("Admin.OrderDesk.markPhone")}</span>}
      {mark.source === "whatsapp" && <span className={`${BADGE} bg-secondary text-muted-foreground`}>{t("Admin.OrderDesk.markWhatsapp")}</span>}
      {mark.source === "instagram" && <span className={`${BADGE} bg-secondary text-muted-foreground`}>{t("Admin.OrderDesk.markInstagram")}</span>}
      {mark.source === "other" && <span className={`${BADGE} bg-secondary text-muted-foreground`}>{t("Admin.OrderDesk.markOther")}</span>}
      {mark.no_answer && <span className={`${BADGE} bg-warning/10 text-warning-text`}>{t("Admin.OrderDesk.markNoAnswer")}</span>}
      {mark.reconfirm && <span className={`${BADGE} bg-destructive/10 text-destructive`}>{t("Admin.OrderDesk.markReconfirm")}</span>}
      {mark.overpaid && <span className={`${BADGE} bg-destructive/10 text-destructive`}>{t("Admin.OrderDesk.markOverpaid")}</span>}
      {paid && !mark.overpaid && (toCollect > 0
        ? <span className={`${BADGE} bg-secondary text-ink`}>{t("Admin.OrderDesk.markToCollect").replace("{amount}", formatAzn(toCollect))}</span>
        : <span className={`${BADGE} bg-success/10 text-success`}>{t("Admin.OrderDesk.markPaid")}</span>)}
    </>
  );
}
