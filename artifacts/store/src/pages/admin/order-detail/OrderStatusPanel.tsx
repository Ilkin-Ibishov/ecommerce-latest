import { useI18n } from "@/lib/i18n/context";
import { getStatusLabelFactory } from "./status-label";
import { RefusedLinesInput } from "./RefusedLinesInput";
import { Notice } from "@/components/ui/notice";

export function OrderStatusPanel({
  order, newStatus, setNewStatus, saving, saved, deliveryFeeInput, setDeliveryFeeInput, feeSaving, feeSaved,
  selectableStatuses, isTerminalStatus, stockNoticeKey, handleSaveFee, handleSaveStatus, refused, setRefused,
}: {
  order: any;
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
}) {
  const { t } = useI18n();
  const getStatusLabel = getStatusLabelFactory(t);
  return (
      <div className="rounded-2xl border border-border bg-card p-4 md:p-6 space-y-4 no-print">
        <h2 className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.OrderDetail.sectionUpdateStatus")}</h2>
        {stockNoticeKey && (
          <Notice tone="warning" role={undefined}>{t(stockNoticeKey)}</Notice>
        )}

        {/* Set delivery fee */}
        <div className="flex flex-wrap items-end gap-3 border-b border-border pb-4">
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
            className="d-press inline-flex min-h-11 items-center justify-center rounded-[10px] border border-input bg-background px-4 text-sm font-medium text-ink hover:bg-muted disabled:opacity-50 md:min-h-10"
          >
            {feeSaving ? t("Admin.Common.saving") : feeSaved ? t("Admin.OrderDetail.saved") : t("Admin.OrderDetail.setFee")}
          </button>
        </div>

        {/* Status update */}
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
            disabled={isTerminalStatus || saving || newStatus === order.status}
            className="d-press inline-flex min-h-11 items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 md:min-h-10"
          >
            {saving ? t("Admin.Common.saving") : saved ? t("Admin.OrderDetail.saved") : t("Admin.OrderDetail.saveStatus")}
          </button>
        </div>
        {newStatus === "delivered" && newStatus !== order.status && (
          <RefusedLinesInput items={order.order_items ?? []} refused={refused} setRefused={setRefused} disabled={saving} />
        )}
        <p className="text-xs text-muted-foreground">{t("Admin.OrderDetail.whatsappAutoNotice")}</p>
      </div>
  );
}
