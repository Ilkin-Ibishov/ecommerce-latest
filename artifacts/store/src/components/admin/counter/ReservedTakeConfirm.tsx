import { AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { ReservedTake } from "./till-checks";
import { OrdersLeftShortText, useOrdersLeftShort } from "@/components/admin/order-desk/OrdersLeftShort";

// The cart takes units a customer has reserved: the seller confirms before payment, and the line
// is then marked reservation_override (S4 AC 13, rules 03-stock.md §3). The warning also names the
// open orders the sale leaves without stock (#441).
export function ReservedTakeConfirm({ takes, confirmed, disabled, onConfirmedChange }: {
  takes: ReservedTake[];
  confirmed: boolean;
  disabled: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
}) {
  const { t } = useI18n();
  const { orders: leftShort, status: leftShortStatus } = useOrdersLeftShort(takes.map((r) => ({ variant_id: r.variant_id, delta: -r.quantity })));
  if (takes.length === 0) return null;
  const items = takes.map((r) => `${r.title} (${r.units})`).join(", ");
  return (
    <div className="d-fade space-y-2 rounded-[12px] bg-warning/10 p-3 text-sm text-warning-text">
      <p id="reserved-take-warning" className="flex items-start gap-1.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {t("Admin.Counter.reservedTakeWarning").replace("{items}", items)}
      </p>
      <OrdersLeftShortText id="reserved-take-orders" orderLabels={leftShort} className="pl-[22px]" />
      {leftShortStatus === "failed" && (
        <p id="reserved-take-orders" className="pl-[22px]">{t("Admin.OrderDesk.ordersLeftShortUnknown")}</p>
      )}
      <div className="flex min-h-11 items-center gap-2">
        <input
          id="reserved-take-confirm"
          name="reserved_take_confirm"
          type="checkbox"
          checked={confirmed}
          disabled={disabled}
          aria-describedby={leftShort.length > 0 || leftShortStatus === "failed" ? "reserved-take-warning reserved-take-orders" : "reserved-take-warning"}
          onChange={(e) => onConfirmedChange(e.target.checked)}
          className="size-5 accent-primary"
        />
        <label htmlFor="reserved-take-confirm" className="font-medium text-ink">{t("Admin.Counter.reservedTakeConfirm")}</label>
      </div>
    </div>
  );
}
