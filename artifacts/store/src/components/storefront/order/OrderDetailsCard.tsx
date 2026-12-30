import type { ReactNode } from "react";
import { Link } from "wouter";
import { Package } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { ProxiedImage } from "@/components/storefront/product-detail/ProxiedImage";
import { formatAddressDetails } from "@/lib/address-details";
import { orderTimeText, type OrderSchedule } from "@/lib/delivery-time";

interface TrackedOrder extends OrderSchedule {
  customer_name: string;
  delivery_address: string;
  address_details?: Partial<Record<"building" | "entrance" | "floor" | "apartment" | "landmark", string | null>> | null;
  notes?: string | null;
  /** S10: null on a store without delivery methods. */
  delivery_method_name?: string | null;
  total_azn: number;
  discount_azn: number;
  delivery_fee_azn?: number | null;
  order_items: TrackedOrderItem[];
}

export interface TrackedOrderItem {
  id: string;
  quantity: number;
  product_title_snapshot: string;
  /** #649: the variant bought (e.g. size or colour); null for a product without variants. */
  variant_title_snapshot?: string | null;
  line_total: number;
  /** #649: live slug; null when the product no longer exists, so the line has no link. */
  product_slug?: string | null;
  /** #649: the product's first picture now; null when it has none. */
  image_url?: string | null;
}

const azn = (amount: number) => formatAzn(amount);

/** "In this order" card on the tracking page: who and where, then the lines and the totals. */
export function OrderDetailsCard({ order, feeKnown }: { order: TrackedOrder; feeKnown: boolean }) {
  const { t, locale } = useI18n();
  const when = orderTimeText(order, locale, t);
  const fee = Number(order.delivery_fee_azn);

  return (
    <section
      aria-labelledby="track-details"
      className="d-rise flex flex-col gap-5 rounded-2xl bg-background p-6 sm:p-8"
      style={{ "--i": 2 } as React.CSSProperties}
    >
      <h2 id="track-details" className="text-lg font-bold text-ink">{t("OrderTracking.orderDetails")}</h2>

      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-[15px] leading-relaxed sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-y-2">
        <dt className="text-muted-foreground">{t("OrderTracking.customerName")}</dt>
        <dd className="mb-2 text-ink sm:mb-0">{order.customer_name}</dd>
        <dt className="text-muted-foreground">{t("OrderTracking.deliveryAddress")}</dt>
        <dd className="text-ink">
          {order.delivery_address}
          {formatAddressDetails(order.address_details, t) && (
            <span className="mt-0.5 block text-[13px] text-muted-foreground">{formatAddressDetails(order.address_details, t)}</span>
          )}
        </dd>
        {order.delivery_method_name && (<>
          <dt className="mt-2 text-muted-foreground sm:mt-0">{t("DeliveryTime.how")}</dt>
          <dd className="text-ink">{order.delivery_method_name}</dd>
        </>)}
        {when && (<>
          <dt className="mt-2 text-muted-foreground sm:mt-0">{t("DeliveryTime.when")}</dt>
          <dd className="text-ink">{when}</dd>
        </>)}
        {order.notes && (<>
          <dt className="mt-2 text-muted-foreground sm:mt-0">{t("OrderTracking.note")}</dt>
          <dd className="whitespace-pre-line text-ink">{order.notes}</dd>
        </>)}
      </dl>

      <div className="flex flex-col">
        <h3 className="sr-only">{t("OrderTracking.orderItems")}</h3>
        <ul className="border-t border-border">
          {order.order_items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-4 border-b border-border py-3">
              <OrderItemLink item={item} locale={locale}>
                <span className="block size-14 shrink-0 overflow-hidden rounded-[10px] bg-muted">
                  {item.image_url ? (
                    <ProxiedImage
                      src={item.image_url}
                      preset="thumbnail"
                      alt={item.product_title_snapshot}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-subtle">
                      <Package size={20} aria-hidden="true" />
                    </span>
                  )}
                </span>
                <span className="min-w-0">
                  <span className="line-clamp-2 block text-[15px] text-ink underline-offset-2 group-hover:underline">{item.product_title_snapshot}</span>
                  {item.variant_title_snapshot && (
                    <span className="block text-[13px] text-muted-foreground">{item.variant_title_snapshot}</span>
                  )}
                  <span className="tabular text-[13px] text-muted-foreground">{t("OrderTracking.quantity")}: {item.quantity}</span>
                </span>
              </OrderItemLink>
              <span className="tabular shrink-0 text-[15px] font-medium text-ink">{azn(Number(item.line_total))}</span>
            </li>
          ))}
        </ul>

        <div className="tabular flex flex-col gap-2 pt-4 text-[15px]">
          {order.discount_azn > 0 && (
            <div className="flex justify-between text-success">
              <span>{t("OrderTracking.discount")}</span>
              <span>-{azn(order.discount_azn)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-muted-foreground">{t("OrderTracking.delivery")}</span>
            <span className={feeKnown && fee === 0 ? "text-success" : "text-ink"}>
              {!feeKnown ? t("OrderTracking.deliveryToldAtConfirmation") : fee === 0 ? t("OrderTracking.free") : azn(fee)}
            </span>
          </div>
          <div className="flex items-baseline justify-between pt-1 text-lg font-bold text-ink">
            <span>{feeKnown ? t("OrderTracking.orderTotal") : t("Checkout.goodsTotal")}</span>
            <span>{azn(order.total_azn)}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * #649: picture and name together open the product's page; a product that no longer exists stays
 * plain text. The link is relative, so it stays on the shop's own host (custom domains included).
 */
function OrderItemLink({ item, locale, children }: { item: TrackedOrderItem; locale: string; children: ReactNode }) {
  const layout = "flex min-w-0 flex-1 items-center gap-3";
  if (!item.product_slug) return <span className={layout}>{children}</span>;
  return (
    <Link
      href={`/${locale}/products/${item.product_slug}`}
      className={`${layout} group -my-1 rounded-[10px] py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      {children}
    </Link>
  );
}
