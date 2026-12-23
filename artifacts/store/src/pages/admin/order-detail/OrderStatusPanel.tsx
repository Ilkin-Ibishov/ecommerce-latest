import { useI18n } from "@/lib/i18n/context";
import { getStatusLabelFactory } from "./status-label";
import { RefusedLinesInput } from "./RefusedLinesInput";
import { Notice } from "@/components/ui/notice";
import { bakuNow } from "@/lib/delivery-time";

import { dButtonVariants } from "@/components/ui/button";
export function OrderStatusPanel({
  order, canSetFee, canSetStatus, newStatus, setNewStatus, saving, saved, deliveryFeeInput, setDeliveryFeeInput, feeSaving, feeSaved,
  selectableStatuses, isTerminalStatus, stockNoticeKey, handleSaveFee, handleSaveStatus, refused, setRefused,
  cancelReason, setCancelReason, windowInput, setWindowInput,
}: {
  order: any;
  /** #541: the delivery fee needs orders.delivery_fee (S13); the status orders.manage. */
  canSetFee: boolean;
  canSetStatus: boolean;
  newStatus: string;
  setNewStatus: (status: string) => void;
  saving: boolean;
  saved: boolean;
  deliveryFeeInput: string;
  setDeliveryFeeInput: (value: string) => void;
  feeSaving: boolean;
  feeSaved: boolean;
  selectableStatuses: string[];
  isTerminalStatus: boolean;
  /** S4: what the status change does to stock (restock, release holds, units with the courier), or null. */
  stockNoticeKey: string | null;
  handleSaveFee: () => void;
  handleSaveStatus: () => void;
  refused: Record<string, string>;
  setRefused: (next: Record<string, string>) => void;
  /** #497 (BR-16): why the order is cancelled, asked when cancelled is picked. */
  cancelReason: string;
  setCancelReason: (value: string) => void;
  /** #614: optional agreed delivery/pickup window when confirming pending -> phone_verified. */
  windowInput: { date: string; start: string; end: string };
  setWindowInput: (value: { date: string; start: string; end: string }) => void;
}) {
  const { t } = useI18n();
  const getStatusLabel = getStatusLabelFactory(t, order?.is_pickup === true);
  return (
      <div className="rounded-2xl border border-border bg-card p-4 md:p-6 space-y-4 no-print">
        <h2 className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.OrderDetail.sectionUpdateStatus")}</h2>
        {stockNoticeKey && (
          <Notice tone="warning" role={undefined}>{t(stockNoticeKey)}</Notice>
        )}

        {/* Set delivery fee */}
        {canSetFee && <div className="flex flex-wrap items-end gap-3 border-b border-border pb-4">
          <label htmlFor="order-delivery-fee" className="basis-full text-sm font-medium text-ink">
            {t("Admin.OrderDetail.fieldDelivery")}
          </label>
          <input
            id="order-delivery-fee"
            type="number"
            step="0.01"
            min="0"
            value={deliveryFeeInput}
            onChange={(e) => setDeliveryFeeInput(e.target.value)}
            placeholder="0.00"
            className="tabular w-32 h-11 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10"
          />
          <button
            type="button"
            onClick={handleSaveFee}
            disabled={feeSaving || deliveryFeeInput.trim() === ""}
            className={dButtonVariants({ variant: "outline" })}
          >
            {feeSaving ? t("Admin.Common.saving") : feeSaved ? t("Admin.OrderDetail.saved") : t("Admin.OrderDetail.setFee")}
          </button>
        </div>}

        {/* Status update */}
        {canSetStatus && <>
        <div className="flex flex-col gap-3 sm:flex-row">
          <select
            aria-label={t("Admin.OrderDetail.sectionUpdateStatus")}
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value)}
            disabled={isTerminalStatus || saving}
            className="min-w-0 flex-1 h-11 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10 disabled:opacity-50"
          >
            {selectableStatuses.map((s) => (
              <option key={s} value={s}>{getStatusLabel(s)}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleSaveStatus}
            disabled={isTerminalStatus || saving || newStatus === order.status || (newStatus === "cancelled" && cancelReason.trim() === "")}
            className={dButtonVariants({ className: "px-5" })}
          >
            {saving ? t("Admin.Common.saving") : saved ? t("Admin.OrderDetail.saved") : t("Admin.OrderDetail.saveStatus")}
          </button>
        </div>
        {newStatus === "phone_verified" && order.status === "pending" && (
          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-sm font-medium text-ink">
              {t(order.is_pickup ? "DeliveryTime.agreedWindowPickupTitle" : "DeliveryTime.agreedWindowTitle")}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input type="date" aria-label={t("DeliveryTime.dayLabel")} min={bakuNow().day} value={windowInput.date} disabled={saving}
                onChange={(e) => setWindowInput({ ...windowInput, date: e.target.value })}
                className="h-10 rounded-[10px] border border-input bg-background px-2 text-sm text-ink" />
              <input type="time" aria-label={t("DeliveryTime.agreedWindowFrom")} value={windowInput.start} disabled={saving}
                onChange={(e) => setWindowInput({ ...windowInput, start: e.target.value })}
                className="h-10 rounded-[10px] border border-input bg-background px-2 text-sm text-ink" />
              <input type="time" aria-label={t("DeliveryTime.agreedWindowTo")} value={windowInput.end} disabled={saving}
                onChange={(e) => setWindowInput({ ...windowInput, end: e.target.value })}
                className="h-10 rounded-[10px] border border-input bg-background px-2 text-sm text-ink" />
            </div>
            <p className="text-xs text-muted-foreground">{t("DeliveryTime.agreedWindowHint")}</p>
          </div>
        )}
        {newStatus === "cancelled" && newStatus !== order.status && (
          <div className="space-y-1">
            <label htmlFor="order-cancel-reason" className="block text-sm font-medium text-ink">{t("Admin.OrderDetail.cancelReasonLabel")}</label>
            <textarea id="order-cancel-reason" rows={2} maxLength={500} required value={cancelReason} disabled={saving}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full rounded-[10px] border border-input bg-background px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring" />
            {order.status === "shipped" && <p className="text-xs text-muted-foreground">{t("Admin.OrderDetail.cancelOnTheWayHint")}</p>}
          </div>
        )}
        {newStatus === "delivered" && newStatus !== order.status && (
          <RefusedLinesInput items={order.order_items ?? []} refused={refused} setRefused={setRefused} disabled={saving} />
        )}
        </>}
        <p className="text-xs text-muted-foreground">{t("Admin.OrderDetail.whatsappAutoNotice")}</p>
      </div>
  );
}
