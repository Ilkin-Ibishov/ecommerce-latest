import { StockCell } from "@/components/admin/StockCell";
import type { MobileRow } from "@/components/admin/MobileRows";
import { Badge } from "@/components/ui/badge";
import { getProxyUrl } from "@/lib/image-proxy";
import { stockTone } from "@/lib/design/tones";
import type { InventoryProduct } from "./types";

export interface InventoryMobileRowOptions {
  t: (key: string) => string;
  canSetStock: boolean;
  canOpenProduct: boolean;
  isOutOfStock: (p: InventoryProduct) => boolean;
  isLowStock: (p: InventoryProduct) => boolean;
  onStockSaved: (id: string, onHand: number) => void;
}

/**
 * #943 A1: a stock line on a phone: photo, name, code · brand · set aside; what can be sold on the right, coloured
 * by how much is left; the shelf count stays editable under it for whoever may set stock.
 */
export function inventoryMobileRow(o: InventoryMobileRowOptions): (p: InventoryProduct) => MobileRow {
  const { t } = o;
  return (p) => {
    const tone = o.isOutOfStock(p) ? "danger" : stockTone(p.available_quantity, o.isLowStock(p));
    return {
      lead: (
        <span className="block size-11 shrink-0 overflow-hidden rounded-[10px] bg-muted" aria-hidden="true">
          {p.image && <img src={getProxyUrl(p.image, "thumbnail")} alt="" className="size-full object-cover" />}
        </span>
      ),
      title: p.title,
      href: o.canOpenProduct ? `/admin/products/${p.id}/edit` : undefined,
      amount: (
        <Badge size="count" variant={tone} title={t("Admin.Inventory.colAvailable")}>
          {p.available_quantity === null ? "—" : p.available_quantity}
        </Badge>
      ),
      aside: p.deficit_quantity > 0
        ? <Badge size="sm" variant="danger">{t("Admin.Inventory.deficitBadge").replace("{count}", String(p.deficit_quantity))}</Badge>
        : undefined,
      meta: [
        p.sku,
        p.brand,
        p.reserved_quantity > 0 ? `${t("Admin.Inventory.colReserved")}: ${p.reserved_quantity}` : null,
      ],
      footer: (
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <span>{t("Admin.Inventory.colOnHand")}</span>
          <StockCell
            productId={p.id}
            initialStock={p.on_hand}
            variantCount={p.variant_count}
            readOnly={!o.canSetStock}
            onSaved={o.onStockSaved}
          />
        </div>
      ),
    };
  };
}
