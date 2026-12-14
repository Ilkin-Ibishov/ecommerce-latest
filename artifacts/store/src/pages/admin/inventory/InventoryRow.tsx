import { Link } from "wouter";
import { AlertTriangle } from "lucide-react";
import { StockCell } from "@/components/admin/StockCell";
import { getProxyUrl } from "@/lib/image-proxy";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { dTd, dTr } from "@/components/admin/stock-ui/d-styles";
import { StockLevel } from "@/components/admin/stock-ui/StockLevel";
import { stockTone } from "@/components/admin/stock-ui/stock-tone";
import { formatMoney } from "./format";
import type { DeadStockVariant, Filter, InventoryProduct } from "./types";

interface Props {
  p: InventoryProduct;
  index: number;
  isAdmin: boolean;
  filter: Filter;
  isOutOfStock: boolean;
  isLowStock: boolean;
  deadInfo: DeadStockVariant | undefined;
  onStockSaved: (id: string, newOnHand: number) => void;
}

export function InventoryRow({ p, index, isAdmin, filter, isOutOfStock, isLowStock, deadInfo, onStockSaved }: Props) {
  const { t } = useI18n();
  const tone = isOutOfStock ? "out" : stockTone(p.available_quantity, isLowStock);
  return (
    <tr
      className={cn(dTr, "d-rise group")}
      style={{ "--i": Math.min(index, 12) } as React.CSSProperties}
    >
      <td data-label="" className={cn(dTd, "max-md:pb-2")}>
        <div className="flex items-center gap-3">
          <div className="size-11 shrink-0 overflow-hidden rounded-[10px] bg-muted">
            {p.image && (
              <img
                src={getProxyUrl(p.image, "thumbnail")}
                alt={p.title}
                className="size-full object-cover transition-transform duration-[400ms] ease-d group-hover:scale-[1.03] motion-reduce:transition-none"
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = p.image!; }}
              />
            )}
          </div>
          <div className="min-w-0">
            {isAdmin ? (
              <Link href={`/admin/products/${p.id}/edit`} className="d-link line-clamp-1 max-w-[260px] font-medium text-foreground">
                {p.title}
              </Link>
            ) : (
              <span className="line-clamp-1 max-w-[260px] font-medium text-foreground">{p.title}</span>
            )}
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">{p.sku ?? "—"}</span>
              {p.brand && <> · {p.brand}</>}
            </p>
          </div>
        </div>
      </td>
      <td data-label={t("Admin.Inventory.colPrice")} className={cn(dTd, "text-right tabular-nums")}>{formatMoney(p.price)}</td>
      <td data-label={t("Admin.Inventory.colOnHand")} className={cn(dTd, "text-right")}>
        <StockCell
          productId={p.id}
          initialStock={p.on_hand}
          variantCount={p.variant_count}
          readOnly={!isAdmin}
          onSaved={onStockSaved}
        />
      </td>
      <td data-label={t("Admin.Inventory.colReserved")} className={cn(dTd, "admin-col-secondary text-right tabular-nums text-muted-foreground")}>
        {p.reserved_quantity}
      </td>
      <td data-label={t("Admin.Inventory.colAvailable")} className={cn(dTd, "text-right")}>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <StockLevel tone={tone}>{p.available_quantity === null ? "—" : p.available_quantity}</StockLevel>
          {p.deficit_quantity > 0 && (
            <span
              className="inline-flex min-h-6 items-center gap-1 rounded-full bg-destructive/10 px-2 text-[11px] font-semibold text-destructive"
              title={t("Admin.Inventory.deficitWarning").replace("{count}", String(p.deficit_quantity))}
            >
              <AlertTriangle size={11} aria-hidden="true" />
              {t("Admin.Inventory.deficitBadge").replace("{count}", String(p.deficit_quantity))}
            </span>
          )}
        </div>
      </td>
      {isAdmin && (
        <td
          data-label={filter === "not_selling" ? t("Admin.Inventory.capitalTiedUp") : t("Admin.Inventory.colValue")}
          className={cn(dTd, "text-right tabular-nums text-muted-foreground")}
        >
          {filter === "not_selling" && deadInfo?.capital_tied_up !== undefined
            ? formatMoney(deadInfo.capital_tied_up)
            : formatMoney(p.price * p.on_hand)}
        </td>
      )}
    </tr>
  );
}
