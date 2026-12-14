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

const BADGE = "px-2 py-0.5 rounded-full text-xs font-medium";

/** Small badges for an order: where it came from, no answer, confirm again, paid by transfer, to collect. */
export function OrderMarkBadges({ mark }: { mark: OrderMarkRow | undefined }) {
  const { t } = useI18n();
  if (!mark) return null;
  const toCollect = Number(mark.to_collect ?? 0);
  const paid = Number(mark.paid_by_transfer ?? 0) > 0;
  return (
    <>
      {mark.source === "phone" && <span className={`${BADGE} bg-muted text-muted-foreground`}>{t("Admin.OrderDesk.markPhone")}</span>}
      {mark.source === "whatsapp" && <span className={`${BADGE} bg-muted text-muted-foreground`}>{t("Admin.OrderDesk.markWhatsapp")}</span>}
      {mark.no_answer && <span className={`${BADGE} bg-amber-500/20 text-amber-700 dark:text-amber-400`}>{t("Admin.OrderDesk.markNoAnswer")}</span>}
      {mark.reconfirm && <span className={`${BADGE} bg-destructive/15 text-destructive`}>{t("Admin.OrderDesk.markReconfirm")}</span>}
      {mark.overpaid && <span className={`${BADGE} bg-destructive/15 text-destructive`}>{t("Admin.OrderDesk.markOverpaid")}</span>}
      {paid && !mark.overpaid && (toCollect > 0
        ? <span className={`${BADGE} bg-blue-500/15 text-blue-700 dark:text-blue-300`}>{t("Admin.OrderDesk.markToCollect").replace("{amount}", formatAzn(toCollect))}</span>
        : <span className={`${BADGE} bg-green-500/15 text-green-700 dark:text-green-400`}>{t("Admin.OrderDesk.markPaid")}</span>)}
    </>
  );
}
