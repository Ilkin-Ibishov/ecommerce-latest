import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { Notice } from "@/components/ui/notice";
import { OrderMarkBadges } from "@/components/admin/order-desk/OrderMarkBadges";
import type { OrderMarkRow } from "@/lib/queries/order-desk";

/** S9 marks on the order page: badges, and a sentence for each mark that asks staff to do something. */
export function OrderMarkNotices({ mark, total }: { mark: OrderMarkRow | undefined; total: number }) {
  const { t } = useI18n();
  if (!mark) return null;
  const paid = Number(mark.paid_by_transfer ?? 0);
  const toCollect = Number(mark.to_collect ?? 0);
  const short = Number(mark.short_units ?? 0);
  return (
    <div className="space-y-2 no-print">
      <div className="flex flex-wrap gap-1.5">
        <OrderMarkBadges mark={mark} />
      </div>
      {short > 0 && (
        <Notice tone="danger" role="status">{t("Admin.OrderDesk.shortNotice").replace("{count}", String(short))}</Notice>
      )}
      {mark.reconfirm && (
        <Notice tone="warning" role="status">
          {t("Admin.OrderDesk.reconfirmNotice").replace("{amount}", formatAzn(mark.reconfirm_total ?? total))}
        </Notice>
      )}
      {mark.no_answer && <Notice tone="warning" role="status">{t("Admin.OrderDesk.noAnswerNotice")}</Notice>}
      {mark.overpaid && <Notice tone="danger" role="status">{t("Admin.OrderDesk.overpaidNotice")}</Notice>}
      {paid > 0 && !mark.overpaid && toCollect > 0 && (
        <Notice tone="info" role="status">
          {t("Admin.OrderDesk.toCollectNotice").replace("{paid}", formatAzn(paid)).replace("{amount}", formatAzn(toCollect))}
        </Notice>
      )}
    </div>
  );
}
