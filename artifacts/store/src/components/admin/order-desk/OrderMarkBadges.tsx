import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { getOrderMarks, type OrderMarkRow } from "@/lib/queries/order-desk";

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

const BADGE = "inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold";

/** Small badges for an order: where it came from, no stock (#441), no answer, confirm again, paid, to collect. */
export function OrderMarkBadges({ mark }: { mark: OrderMarkRow | undefined }) {
  const { t } = useI18n();
  if (!mark) return null;
  const toCollect = Number(mark.to_collect ?? 0);
  const paid = Number(mark.paid_by_transfer ?? 0) > 0;
  const short = Number(mark.short_units ?? 0);
  return (
    <>
      {short > 0 && <span className={`${BADGE} bg-destructive/10 text-destructive`}>{t("Admin.OrderDesk.markShort").replace("{count}", String(short))}</span>}
      {mark.source === "phone" && <span className={`${BADGE} bg-secondary text-muted-foreground`}>{t("Admin.OrderDesk.markPhone")}</span>}
      {mark.source === "whatsapp" && <span className={`${BADGE} bg-secondary text-muted-foreground`}>{t("Admin.OrderDesk.markWhatsapp")}</span>}
      {mark.no_answer && <span className={`${BADGE} bg-warning/10 text-warning`}>{t("Admin.OrderDesk.markNoAnswer")}</span>}
      {mark.reconfirm && <span className={`${BADGE} bg-destructive/10 text-destructive`}>{t("Admin.OrderDesk.markReconfirm")}</span>}
      {mark.overpaid && <span className={`${BADGE} bg-destructive/10 text-destructive`}>{t("Admin.OrderDesk.markOverpaid")}</span>}
      {paid && !mark.overpaid && (toCollect > 0
        ? <span className={`${BADGE} bg-secondary text-ink`}>{t("Admin.OrderDesk.markToCollect").replace("{amount}", formatAzn(toCollect))}</span>
        : <span className={`${BADGE} bg-success/10 text-success`}>{t("Admin.OrderDesk.markPaid")}</span>)}
    </>
  );
}
