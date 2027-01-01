import { ImagePlus } from "lucide-react";
import type { MobileRow } from "@/components/admin/MobileRows";
import type { RowAction } from "@/components/admin/RowActionsSheet";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { getProxyUrl } from "@/lib/image-proxy";
import { getTranslatedField } from "@/lib/utils";
import type { ProductListItem } from "./ProductRow";

export interface ProductMobileRowOptions {
  t: (key: string) => string;
  locale: string;
  editHref: (p: ProductListItem) => string;
  isSelected: (id: string) => boolean;
  /** #541: duplicate, status changes and delete need products.manage. */
  canManage: boolean;
  onToggle: (id: string) => void;
  onDuplicate: (p: ProductListItem) => void;
  onDelete: (p: ProductListItem) => void;
  onStatus: (p: ProductListItem, next: "active" | "hidden" | "archived") => void;
}

/**
 * #943 A1: a product on a phone: checkbox and photo, name, code · brand · shelf count, price on the right.
 * No bare icons; the rarer steps sit in the "⋯" sheet with labels, delete last (it still asks first).
 */
export function productMobileRow(o: ProductMobileRowOptions): (p: ProductListItem) => MobileRow {
  const { t, locale } = o;
  return (p) => {
    const title = getTranslatedField(p.product_translations, locale, "title", t("Admin.Products.untitled"));
    const img = [...(p.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0]?.url ?? null;
    const status = p.status ?? "active";
    const actions: RowAction[] = [];
    if (o.canManage) {
      actions.push({ label: t("Admin.Products.duplicate"), onSelect: () => o.onDuplicate(p) });
      if (status === "active") actions.push({ label: t("Admin.Products.status.hide"), onSelect: () => o.onStatus(p, "hidden") });
      if (status === "hidden") actions.push({ label: t("Admin.Products.status.show"), onSelect: () => o.onStatus(p, "active") });
      if (status !== "archived") actions.push({ label: t("Admin.Products.status.archive"), onSelect: () => o.onStatus(p, "archived") });
      if (status === "archived") actions.push({ label: t("Admin.Products.status.restore"), onSelect: () => o.onStatus(p, "active") });
      actions.push({ label: t("Admin.Common.delete"), onSelect: () => o.onDelete(p), danger: true });
    }
    return {
      lead: (
        <div className="flex items-center gap-2">
          <label className="-my-1.5 -ml-2 inline-flex size-11 cursor-pointer items-center justify-center">
            <input
              type="checkbox"
              checked={o.isSelected(p.id)}
              onChange={() => o.onToggle(p.id)}
              aria-label={title}
              className="size-5 cursor-pointer rounded-md accent-foreground"
            />
          </label>
          <span className="relative block size-12 shrink-0 overflow-hidden rounded-[10px] bg-muted" aria-hidden="true">
            {img
              ? <img src={getProxyUrl(img, "thumbnail")} alt="" className="size-full object-cover" />
              : <span className="absolute inset-0 flex items-center justify-center text-muted-foreground"><ImagePlus size={16} /></span>}
          </span>
        </div>
      ),
      title,
      href: o.editHref(p),
      amount: <Money value={Number(p.price)} />,
      aside: status === "hidden"
        ? <Badge size="sm" variant="warning">{t("Admin.Products.status.hiddenPill")}</Badge>
        : status === "archived" ? <Badge size="sm" variant="neutral">{t("Admin.Products.status.archivedPill")}</Badge> : undefined,
      meta: [
        p.sku ? `${t("Admin.Products.colSku")} ${p.sku}` : null,
        p.brand,
        `${t("Admin.Products.colStock")}: ${Number(p.on_hand ?? 0)}`,
        p.is_on_sale ? t("Admin.Products.flagSale") : null,
        p.is_featured ? t("Admin.Products.flagFeatured") : null,
        p.is_deal_of_day ? t("Admin.Products.flagDeal") : null,
      ],
      actionsTitle: title,
      actions,
    };
  };
}
