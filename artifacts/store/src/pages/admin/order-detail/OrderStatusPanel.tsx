import { useI18n } from "@/lib/i18n/context";
import { getStatusLabelFactory } from "./status-label";
import { RefusedLinesInput } from "./RefusedLinesInput";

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
      <div className="bg-card border border-border rounded-xl p-5 space-y-4 no-print">
        <h2 className="font-semibold text-sm">{t("Admin.OrderDetail.sectionUpdateStatus")}</h2>
        {stockNoticeKey && (
          <div className="text-xs text-amber-600 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
            ⚠ {t(stockNoticeKey)}
          </div>
        )}

        {/* Set delivery fee */}
        <div className="flex gap-3 items-center flex-wrap pb-3 border-b border-border">
          <label htmlFor="order-delivery-fee" className="text-xs font-medium text-muted-foreground min-w-[120px]">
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
            className="px-3 py-2 rounded-lg border border-border bg-background text-sm w-32 focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <button
            type="button"
            onClick={handleSaveFee}
            disabled={feeSaving || deliveryFeeInput.trim() === ""}
            className="px-4 py-2 bg-secondary text-secondary-foreground rounded-lg text-sm font-medium hover:bg-secondary/80 transition disabled:opacity-50"
          >
            {feeSaving ? t("Admin.Common.saving") : feeSaved ? t("Admin.OrderDetail.saved") : t("Admin.OrderDetail.setFee")}
          </button>
        </div>

        {/* Status update */}
        <div className="flex gap-3 flex-wrap">
          <select
            aria-label={t("Admin.OrderDetail.sectionUpdateStatus")}
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value)}
            disabled={isTerminalStatus || saving}
            className="px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
          >
            {selectableStatuses.map((s) => (
              <option key={s} value={s}>{getStatusLabel(s)}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleSaveStatus}
            disabled={isTerminalStatus || saving || newStatus === order.status}
            className="px-5 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50"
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
