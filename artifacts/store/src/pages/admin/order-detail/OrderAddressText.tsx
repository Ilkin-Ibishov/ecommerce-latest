import { useI18n } from "@/lib/i18n/context";
import { formatAddressDetails } from "@/lib/address-details";
import { googleMapsUrl, orderPoint } from "@/lib/maps/map-links";

type AddressRow = {
  is_pickup?: boolean | null;
  delivery_address?: string | null;
  city?: string | null;
  building?: string | null;
  entrance?: string | null;
  floor?: string | null;
  apartment?: string | null;
  landmark?: string | null;
  delivery_lat?: number | string | null;
  delivery_lng?: number | string | null;
};

/**
 * The order's delivery address as the courier needs it: the text, the details and a Google Maps link (#503: the exact
 * pin when the customer set one, otherwise a search for the text). Shared by the customer card and the address panel.
 */
export function OrderAddressText({ order }: { order: AddressRow }) {
  const { t } = useI18n();
  const details = formatAddressDetails(order, t);
  const point = orderPoint(order);
  return (
    <>
      {order.delivery_address}
      {details && <span className="mt-0.5 block text-muted-foreground">{details}</span>}
      {!order.is_pickup && order.delivery_address && (
        <span className="mt-1 block text-[13px]">
          <a href={googleMapsUrl([order.city, order.delivery_address].filter(Boolean).join(", "), point)}
            target="_blank" rel="noopener noreferrer" className="d-link">
            {t("Admin.OrderDetail.openInGoogleMaps")}
          </a>
          {point && <span className="text-muted-foreground"> · {t("Admin.OrderDetail.pinnedOnMap")}</span>}
        </span>
      )}
    </>
  );
}
