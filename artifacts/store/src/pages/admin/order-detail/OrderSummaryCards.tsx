import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";


export function OrderSummaryCards({ order }: { order: any }) {
  const { t, locale } = useI18n();
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-xl p-5 space-y-3">
          <h2 className="font-semibold text-sm">{t("Admin.OrderDetail.sectionCustomer")}</h2>
          <div className="space-y-1 text-sm">
            <p><span className="text-muted-foreground">{t("Admin.OrderDetail.fieldName")}</span> {order.customer_name}</p>
            <p><span className="text-muted-foreground">{t("Admin.OrderDetail.fieldPhone")}</span> {order.customer_phone}</p>
            <p><span className="text-muted-foreground">{t("Admin.OrderDetail.fieldAddress")}</span> {order.delivery_address}</p>
            {order.notes && <p><span className="text-muted-foreground">{t("Admin.OrderDetail.fieldNotes")}</span> {order.notes}</p>}
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 space-y-3">
          <h2 className="font-semibold text-sm">{t("Admin.OrderDetail.sectionOrderInfo")}</h2>
          <div className="space-y-1 text-sm">
            <p><span className="text-muted-foreground">{t("Admin.OrderDetail.fieldPlaced")}</span> {formatDateTime(order.created_at)}</p>
            <p><span className="text-muted-foreground">{t("Admin.OrderDetail.fieldSubtotal")}</span> {Number(order.subtotal_azn ?? order.total_azn).toFixed(2)} AZN</p>
            {Number(order.discount_azn) > 0 && (
              <p><span className="text-muted-foreground">{t("Admin.OrderDetail.fieldDiscount")}</span> -{Number(order.discount_azn).toFixed(2)} AZN {order.coupons?.code && `(${order.coupons.code})`}</p>
            )}
            <p>
              <span className="text-muted-foreground">{t("Admin.OrderDetail.fieldDelivery")}</span>{" "}
              {order.delivery_fee_azn === null || order.delivery_fee_azn === undefined ? (
                <span className="text-amber-500 font-medium">{t("Admin.OrderDetail.deliveryNotSet")}</span>
              ) : Number(order.delivery_fee_azn) === 0 ? (
                t("Admin.OrderDetail.free")
              ) : (
                `${Number(order.delivery_fee_azn).toFixed(2)} AZN`
              )}
            </p>
            <p className="font-bold"><span className="text-muted-foreground font-normal">{t("Admin.OrderDetail.fieldTotal")}</span> {Number(order.total_azn).toFixed(2)} AZN</p>
          </div>
        </div>
      </div>

      {/* Items */}
      <div className="bg-card border border-border rounded-xl p-5 space-y-3">
        <h2 className="font-semibold text-sm">{t("Admin.OrderDetail.sectionItems")}</h2>
        <div className="divide-y divide-border">
          {(order.order_items ?? []).map((item: any) => (
            <div key={item.id} className="flex justify-between py-2 text-sm">
              <span className="text-muted-foreground">
                {item.product_title_snapshot ?? item.products?.product_translations?.[0]?.title ?? t("Admin.Counter.productFallback")} ×{item.quantity}
              </span>
              <span className="font-medium">{Number(item.line_total).toFixed(2)} AZN</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
