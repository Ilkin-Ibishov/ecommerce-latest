import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { Money } from "@/components/ui/money";
import { Badge } from "@/components/ui/badge";

import { Panel } from "@/components/ui/panel";
import { formatAddressDetails } from "@/lib/address-details";
import { googleMapsUrl, orderPoint } from "@/lib/maps/map-links";
import { actualTotal, keptAmount, type DeliveredByItem } from "./refused-lines";
/** One label and value row; the label keeps its trailing colon in the text for screen readers. */
function Row({ label, children, strong = false }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(96px,auto)_1fr] gap-3 py-1.5">
      <dt className="text-muted-foreground">{label.replace(/:$/, "")}</dt>
      <dd className={strong ? "font-semibold text-ink" : "text-ink"}>{children}</dd>
    </div>
  );
}

export function OrderSummaryCards({ order, delivered }: { order: any; delivered?: DeliveredByItem | null }) {
  const { t } = useI18n();
  const items = order.order_items ?? [];
  const realTotal = actualTotal(Number(order.total_azn), items, delivered);
  const feeMissing = order.delivery_fee_azn === null || order.delivery_fee_azn === undefined;
  return (
    <>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
        <Panel title={t("Admin.OrderDetail.sectionCustomer")}>
          <dl className="text-sm">
            <Row label={t("Admin.OrderDetail.fieldName")}>{order.customer_name}</Row>
            <Row label={t("Admin.OrderDetail.fieldPhone")}>
              <a href={`tel:${order.customer_phone}`} className="d-link tabular">{order.customer_phone}</a>
            </Row>
            <Row label={t("Admin.OrderDetail.fieldAddress")}>
              {order.delivery_address}
              {formatAddressDetails(order, t) && (
                <span className="mt-0.5 block text-muted-foreground">{formatAddressDetails(order, t)}</span>
              )}
              {!order.is_pickup && order.delivery_address && (
                <span className="mt-1 block text-[13px]">
                  {/* #503: the exact pin when the customer set one, otherwise a search for the text. */}
                  <a href={googleMapsUrl([order.city, order.delivery_address].filter(Boolean).join(", "), orderPoint(order))}
                    target="_blank" rel="noopener noreferrer" className="d-link">
                    {t("Admin.OrderDetail.openInGoogleMaps")}
                  </a>
                  {orderPoint(order) && <span className="text-muted-foreground"> · {t("Admin.OrderDetail.pinnedOnMap")}</span>}
                </span>
              )}
            </Row>
            {order.notes && <Row label={t("Admin.OrderDetail.fieldNotes")}>{order.notes}</Row>}
          </dl>
        </Panel>

        <Panel title={t("Admin.OrderDetail.sectionOrderInfo")}>
          <dl className="text-sm">
            <Row label={t("Admin.OrderDetail.fieldPlaced")}><span className="tabular">{formatDateTime(order.created_at)}</span></Row>
            <Row label={t("Admin.OrderDetail.fieldSubtotal")}><Money value={order.subtotal_azn ?? order.total_azn} /></Row>
            {Number(order.discount_azn) > 0 && (
              <Row label={t("Admin.OrderDetail.fieldDiscount")}>
                <Money value={-Number(order.discount_azn)} /> {order.coupons?.code && <span className="text-muted-foreground">({order.coupons.code})</span>}
              </Row>
            )}
            <Row label={t("Admin.OrderDetail.fieldDelivery")}>
              {feeMissing ? (
                <Badge variant="warning">{t("Admin.OrderDetail.deliveryNotSet")}</Badge>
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
            {realTotal !== null && (
              <div className="flex items-baseline justify-between gap-3 pt-1">
                <dt className="font-semibold text-warning">{t("Admin.OrderDetail.actualTotal")}</dt>
                <dd className="text-lg font-semibold text-ink"><Money value={realTotal} /></dd>
              </div>
            )}
          </dl>
        </Panel>
      </div>

      {/* Items */}
      <Panel
        title={t("Admin.OrderDetail.sectionItems")}
        action={<span className="text-sm text-muted-foreground">{t("Admin.SellUi.itemsCount").replace("{count}", String(items.length))}</span>}
      >
        <ul className="-mt-2 divide-y divide-border">
          {items.map((item: any) => {
            const kept = delivered?.[item.id];
            const refused = kept === undefined ? 0 : Number(item.quantity) - kept;
            return (
              <li key={item.id} className="flex items-baseline justify-between gap-4 py-3 text-sm">
                <span className="min-w-0 text-ink">
                  {item.product_title_snapshot ?? item.products?.product_translations?.[0]?.title ?? t("Admin.Counter.productFallback")}
                  <span className="tabular ml-1.5 text-muted-foreground">×{item.quantity}</span>
                  {refused > 0 && kept !== undefined && (
                    <span className="mt-0.5 block text-xs text-warning">
                      {t("Admin.OrderDetail.itemDelivered").replace("{count}", String(kept))}
                      {" · "}
                      {t("Admin.OrderDetail.itemRefused").replace("{count}", String(refused))}
                    </span>
                  )}
                </span>
                <span className="text-right">
                  <Money value={item.line_total} className={refused > 0 ? "font-semibold text-muted-foreground line-through" : "font-semibold text-ink"} />
                  {refused > 0 && kept !== undefined && (
                    <span className="block text-xs text-ink">
                      {t("Admin.OrderDetail.itemKeptAmount")}: <Money value={keptAmount(Number(item.line_total), Number(item.quantity), kept)} className="font-semibold" />
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </Panel>
    </>
  );
}
