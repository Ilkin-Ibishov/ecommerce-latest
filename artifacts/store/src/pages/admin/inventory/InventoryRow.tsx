import { Link } from "wouter";
import { AlertTriangle } from "lucide-react";
import { StockCell } from "@/components/admin/StockCell";
import { getProxyUrl } from "@/lib/image-proxy";
import { useI18n } from "@/lib/i18n/context";
import type { DeadStockVariant, Filter, InventoryProduct } from "./types";

interface Props {
  p: InventoryProduct;
  isAdmin: boolean;
  filter: Filter;
  isOutOfStock: boolean;
  isLowStock: boolean;
  deadInfo: DeadStockVariant | undefined;
  onStockSaved: (id: string, newOnHand: number) => void;
}

export function InventoryRow({ p, isAdmin, filter, isOutOfStock, isLowStock, deadInfo, onStockSaved }: Props) {
  const { t } = useI18n();
  return (
    <tr
      className={`border-b border-border/50 hover:bg-muted/20 transition ${
        isOutOfStock
          ? "bg-red-500/5"
          : isLowStock
          ? "bg-orange-500/5"
          : ""
      }`}
    >
      <td data-label={t("Admin.Inventory.colProduct")} className="px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-muted overflow-hidden shrink-0">
            {p.image
              ? <img src={getProxyUrl(p.image, "thumbnail")} alt={p.title} className="w-full h-full object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).src = p.image!; }} />
              : <div className="w-full h-full bg-muted" />}
          </div>
          {isAdmin ? (
            <Link
              href={`/admin/products/${p.id}/edit`}
              className="font-medium hover:text-primary transition line-clamp-1 max-w-[220px]"
            >
              {p.title}
            </Link>
          ) : (
            <span className="font-medium line-clamp-1 max-w-[220px]">{p.title}</span>
          )}
        </div>
      </td>
      <td data-label={t("Admin.Inventory.colSku")} className="px-4 py-3 text-muted-foreground text-xs font-mono">{p.sku ?? "—"}</td>
      <td data-label={t("Admin.Inventory.colBrand")} className="px-4 py-3 text-muted-foreground text-xs">{p.brand ?? "—"}</td>
      <td data-label={t("Admin.Inventory.colPrice")} className="px-4 py-3 text-right">{p.price.toFixed(2)} AZN</td>
      <td data-label={t("Admin.Inventory.colOnHand")} className="px-4 py-3 text-right">
        <StockCell
          productId={p.id}
          initialStock={p.on_hand}
          variantCount={p.variant_count}
          readOnly={!isAdmin}
          onSaved={onStockSaved}
        />
      </td>
      <td data-label={t("Admin.Inventory.colReserved")} className="px-4 py-3 text-right font-mono text-muted-foreground">
        {p.reserved_quantity}
      </td>
      <td data-label={t("Admin.Inventory.colAvailable")} className="px-4 py-3 text-right">
        <div className="flex items-center justify-end gap-1.5">
          <span className={`font-semibold ${p.available_quantity === 0 ? "text-red-500" : ""}`}>
            {p.available_quantity === null ? "—" : p.available_quantity}
          </span>
          {p.deficit_quantity > 0 && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-destructive/15 text-destructive"
              title={t("Admin.Inventory.deficitWarning").replace("{count}", String(p.deficit_quantity))}
            >
              <AlertTriangle size={10} /> {t("Admin.Inventory.deficitBadge").replace("{count}", String(p.deficit_quantity))}
            </span>
          )}
        </div>
      </td>
      {isAdmin && (
        <td data-label={filter === "not_selling" ? t("Admin.Inventory.capitalTiedUp") : t("Admin.Inventory.colValue")} className="px-4 py-3 text-right text-muted-foreground">
          {filter === "not_selling" && deadInfo?.capital_tied_up !== undefined
            ? `${deadInfo.capital_tied_up.toFixed(2)} AZN`
            : `${(p.price * p.on_hand).toFixed(2)} AZN`}
        </td>
      )}
    </tr>
  );
}
