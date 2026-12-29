import { Link } from "wouter";
import { Archive, ArchiveRestore, Copy, Eye, EyeOff, ImagePlus, Pencil, Trash2 } from "lucide-react";
import { StockCell } from "@/components/admin/StockCell";
import { PriceCell } from "@/components/admin/PriceCell";
import { getProxyUrl } from "@/lib/image-proxy";
import { useI18n } from "@/lib/i18n/context";
import { cn, getTranslatedField } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
import { D_TD } from "@/lib/design/d-classes";
import { Badge } from "@/components/ui/badge";
/** One product as the list API returns it; only the fields this row reads. */
export interface ProductListItem {
  id: string;
  slug?: string;
  kind?: string;
  sku?: string | null;
  brand?: string | null;
  price: number | string;
  on_hand?: number | null;
  reserved_quantity?: number | null;
  variant_count?: number;
  is_featured?: boolean;
  is_on_sale?: boolean;
  is_deal_of_day?: boolean;
  /** #658: "active", "hidden" or "archived" (older servers send none: active). */
  status?: string;
  product_images?: Array<{ url: string; sort_order: number }>;
  product_translations?: Array<{ lang_code: string; title?: string }>;
}

interface Props {
  p: ProductListItem;
  index: number;
  selected: boolean;
  editHref: string;
  onToggle: () => void;
  /** #541: duplicate, delete and the inline price need products.manage; the inline stock stock.adjust. */
  canManage: boolean;
  canSetStock: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
  /** #658: hide, archive or restore (to active) this product. */
  onStatus: (next: "active" | "hidden" | "archived") => void;
  onPriceSaved: (id: string, price: number) => void;
  onStockSaved: (id: string, onHand: number) => void;
}

/** A product row of design D: 56 px photo (dashed "+" when there is none), name with code, price, stock. */
export function ProductRow({ p, index, selected, editHref, canManage, canSetStock, onToggle, onDuplicate, onDelete, onStatus, onPriceSaved, onStockSaved }: Props) {
  const { t, locale } = useI18n();
  const img = [...(p.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0]?.url ?? null;
  const title = getTranslatedField(p.product_translations, locale, "title", t("Admin.Products.untitled"));
  const meta = [p.sku ? `${t("Admin.Products.colSku")} ${p.sku}` : null, p.brand].filter(Boolean).join(" · ");
  const status = p.status ?? "active";

  return (
    <tr
      className={cn(
        "d-rise relative border-b border-border transition-colors duration-200 hover:bg-muted/60",
        selected && "bg-muted",
      )}
      style={{ "--i": Math.min(index, 12) } as React.CSSProperties}
    >
      <td className={cn(D_TD, "w-10 max-md:absolute max-md:right-1 max-md:top-1 max-md:z-[1]")}>
        <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center md:min-h-0 md:min-w-0">
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggle}
            aria-label={title}
            className="size-5 cursor-pointer rounded-md accent-foreground"
          />
        </label>
      </td>
      <td className={D_TD}>
        <div className="flex items-center gap-3 max-md:pr-10">
          <Link
            href={editHref}
            tabIndex={-1}
            aria-hidden="true"
            className="group/img relative block size-14 shrink-0 overflow-hidden rounded-[10px] bg-muted"
          >
            {img ? (
              <img
                src={getProxyUrl(img, "thumbnail")}
                alt=""
                className="size-full object-cover transition-transform duration-300 ease-d group-hover/img:scale-[1.03] motion-reduce:transition-none"
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = img; }}
              />
            ) : (
              <span className="absolute inset-0 flex items-center justify-center rounded-[10px] border-[1.5px] border-dashed border-subtle bg-background text-muted-foreground transition-colors group-hover/img:border-foreground/50 group-hover/img:text-foreground">
                <ImagePlus size={18} />
              </span>
            )}
          </Link>
          <div className="min-w-0">
            <Link href={editHref} className="d-link line-clamp-1 text-[15px] font-medium text-foreground">
              {title}
            </Link>
            {meta && <p className="mt-0.5 line-clamp-1 text-[13px] text-muted-foreground">{meta}</p>}
            {(status !== "active" || p.is_featured || p.is_on_sale || p.is_deal_of_day) && (
              <div className="mt-1 flex flex-wrap gap-1">
                {status === "hidden" && <Badge size="sm" variant="warning">{t("Admin.Products.status.hiddenPill")}</Badge>}
                {status === "archived" && <Badge size="sm" variant="neutral">{t("Admin.Products.status.archivedPill")}</Badge>}
                {p.is_featured && <Flag>{t("Admin.Products.flagFeatured")}</Flag>}
                {p.is_on_sale && <Flag sale>{t("Admin.Products.flagSale")}</Flag>}
                {p.is_deal_of_day && <Flag>{t("Admin.Products.flagDeal")}</Flag>}
              </div>
            )}
          </div>
        </div>
      </td>
      <td data-label={t("Admin.Products.colPrice")} className={cn(D_TD, "text-right tabular-nums text-[15px]")}>
        <PriceCell productId={p.id} initialPrice={Number(p.price)} onSaved={onPriceSaved} readOnly={!canManage} />
      </td>
      <td data-label={t("Admin.Products.colStock")} className={cn(D_TD, "text-right tabular-nums")}>
        <StockCell
          productId={p.id}
          initialStock={Number(p.on_hand ?? 0)}
          reserved={Number(p.reserved_quantity ?? 0)}
          variantCount={typeof p.variant_count === "number" ? p.variant_count : undefined}
          onSaved={onStockSaved}
          readOnly={!canSetStock}
        />
      </td>
      <td className={cn(D_TD, "md:pr-2")}>
        <div className="flex items-center justify-end gap-0.5">
          {canManage && <button type="button" onClick={onDuplicate} title={t("Admin.Products.duplicate")} aria-label={t("Admin.Products.duplicate")} className={dButtonVariants({ variant: "quiet", size: "iconRow" })}>
            <Copy size={15} aria-hidden="true" />
          </button>}
          <Link href={editHref} aria-label={`${t("Admin.Common.edit")} ${title}`} className={dButtonVariants({ variant: "quiet", size: "iconRow" })}>
            <Pencil size={15} aria-hidden="true" />
          </Link>
          {canManage && status === "active" && <RowAction label={`${t("Admin.Products.status.hide")}: ${title}`} onClick={() => onStatus("hidden")}><EyeOff size={15} aria-hidden="true" /></RowAction>}
          {canManage && status === "hidden" && <RowAction label={`${t("Admin.Products.status.show")}: ${title}`} onClick={() => onStatus("active")}><Eye size={15} aria-hidden="true" /></RowAction>}
          {canManage && status !== "archived" && <RowAction label={`${t("Admin.Products.status.archive")}: ${title}`} onClick={() => onStatus("archived")}><Archive size={15} aria-hidden="true" /></RowAction>}
          {canManage && status === "archived" && <RowAction label={`${t("Admin.Products.status.restore")}: ${title}`} onClick={() => onStatus("active")}><ArchiveRestore size={15} aria-hidden="true" /></RowAction>}
          {canManage && <button type="button" onClick={onDelete} aria-label={`${t("Admin.Common.delete")} ${title}`} className={dButtonVariants({ variant: "quietDanger", size: "iconRow" })}>
            <Trash2 size={15} aria-hidden="true" />
          </button>}
        </div>
      </td>
    </tr>
  );
}

function Flag({ children, sale }: { children: React.ReactNode; sale?: boolean }) {
  return (
    <Badge size="sm" variant={sale ? "danger" : "neutral"}>
      {children}
    </Badge>
  );
}

function RowAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className={dButtonVariants({ variant: "quiet", size: "iconRow" })}>
      {children}
    </button>
  );
}
