import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { Money } from "@/components/ui/money";
import { StatusBadge } from "@/components/admin/sell-ui/StatusBadge";
import { PANEL, PANEL_TITLE } from "@/components/admin/sell-ui/panel-classes";

/** One label and value row; the label keeps its trailing colon in the text for screen readers. */
function Row({ label, children, strong = false }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(96px,auto)_1fr] gap-3 py-1.5">
      <dt className="text-muted-foreground">{label.replace(/:$/, "")}</dt>
      <dd className={strong ? "font-semibold text-ink" : "text-ink"}>{children}</dd>
    </div>
  );
}

export function OrderSummaryCards({ order }: { order: any }) {
  const { t } = useI18n();
  const items = order.order_items ?? [];
  const feeMissing = order.delivery_fee_azn === null || order.delivery_fee_azn === undefined;
  return (
    <>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
        <section className={PANEL}>
          <h2 className={PANEL_TITLE}>{t("Admin.OrderDetail.sectionCustomer")}</h2>
          <dl className="mt-3 text-sm">
            <Row label={t("Admin.OrderDetail.fieldName")}>{order.customer_name}</Row>
            <Row label={t("Admin.OrderDetail.fieldPhone")}>
              <a href={`tel:${order.customer_phone}`} className="d-link tabular">{order.customer_phone}</a>
            </Row>
            <Row label={t("Admin.OrderDetail.fieldAddress")}>{order.delivery_address}</Row>
            {order.notes && <Row label={t("Admin.OrderDetail.fieldNotes")}>{order.notes}</Row>}
          </dl>
        </section>

        <section className={PANEL}>
          <h2 className={PANEL_TITLE}>{t("Admin.OrderDetail.sectionOrderInfo")}</h2>
          <dl className="mt-3 text-sm">
            <Row label={t("Admin.OrderDetail.fieldPlaced")}><span className="tabular">{formatDateTime(order.created_at)}</span></Row>
            <Row label={t("Admin.OrderDetail.fieldSubtotal")}><Money value={order.subtotal_azn ?? order.total_azn} /></Row>
            {Number(order.discount_azn) > 0 && (
              <Row label={t("Admin.OrderDetail.fieldDiscount")}>
                <Money value={-Number(order.discount_azn)} /> {order.coupons?.code && <span className="text-muted-foreground">({order.coupons.code})</span>}
              </Row>
            )}
            <Row label={t("Admin.OrderDetail.fieldDelivery")}>
              {feeMissing ? (
                <StatusBadge tone="warning">{t("Admin.OrderDetail.deliveryNotSet")}</StatusBadge>
              ) : Number(order.delivery_fee_azn) === 0 ? (
                t("Admin.OrderDetail.free")
              ) : (
                <Money value={order.delivery_fee_azn} />
              )}
            </Row>
            <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-border pt-3">
              <dt className="font-semibold text-ink">{t("Admin.OrderDetail.fieldTotal").replace(/:$/, "")}</dt>
              <dd className="text-lg font-semibold text-ink"><Money value={order.total_azn} /></dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Items */}
      <section className={PANEL}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className={PANEL_TITLE}>{t("Admin.OrderDetail.sectionItems")}</h2>
          <span className="text-sm text-muted-foreground">{t("Admin.SellUi.itemsCount").replace("{count}", String(items.length))}</span>
        </div>
        <ul className="mt-2 divide-y divide-border">
          {items.map((item: any) => (
            <li key={item.id} className="flex items-baseline justify-between gap-4 py-3 text-sm">
              <span className="min-w-0 text-ink">
                {item.product_title_snapshot ?? item.products?.product_translations?.[0]?.title ?? t("Admin.Counter.productFallback")}
                <span className="tabular ml-1.5 text-muted-foreground">×{item.quantity}</span>
              </span>
              <Money value={item.line_total} className="font-semibold text-ink" />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
