import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { categoryTitle, missingLanguages, type CategoryNode } from "./category-tree";

import { dButtonVariants } from "@/components/ui/button";
export interface RowHandlers {
  canReorder: boolean;
  canDelete: boolean;
  onMove: (node: CategoryNode, siblings: CategoryNode[], dir: -1 | 1) => void;
  onToggle: (node: CategoryNode) => void;
  onAddSub: (node: CategoryNode) => void;
  onEdit: (node: CategoryNode) => void;
  onDelete: (node: CategoryNode) => void;
}

const iconBtn = cn(dButtonVariants({ variant: "quiet", size: "iconRow" }), "disabled:opacity-30");

function Row({ node, siblings, index, isSub, h }: { node: CategoryNode; siblings: CategoryNode[]; index: number; isSub: boolean; h: RowHandlers }) {
  const { t, locale } = useI18n();
  const title = categoryTitle(node.category_translations, locale, t("Admin.Products.untitled"));
  const missing = missingLanguages(node.category_translations);
  const name = (key: string) => t(key).replace("{name}", title);
  return (
    <tr className="d-rise border-b border-border transition-colors duration-200 hover:bg-muted/60">
      <td data-label="" className={isSub ? "px-4 py-2.5 pl-10 text-sm max-md:pl-6" : "px-4 py-3 font-semibold text-foreground"}>
        <div className="flex flex-wrap items-center gap-2">
          {isSub && <span className="text-subtle" aria-hidden="true">└</span>}
          {!isSub && node.icon_url && <img src={node.icon_url} alt="" className="size-6 rounded-md object-cover" />}
          <span className={isSub ? "text-muted-foreground" : undefined}>{title}</span>
          {!isSub && node.subcategories.length > 0 && <span className="text-xs text-muted-foreground font-normal">({node.subcategories.length})</span>}
          {missing.length > 0 && (
            <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning">
              {t("Admin.Categories.missingTranslations").replace("{langs}", missing.join(", ").toUpperCase())}
            </span>
          )}
        </div>
      </td>
      <td data-label={t("Admin.Categories.columnProducts")} className="px-4 py-2 text-right tabular-nums text-muted-foreground">{node.productCount}</td>
      <td data-label={t("Admin.Categories.columnSlug")} className="admin-col-secondary px-4 py-2 font-mono text-xs text-muted-foreground">{node.slug}</td>
      <td data-label={t("Admin.Categories.columnStatus")} className="px-4 py-2">
        <span className={`inline-flex min-h-6 items-center rounded-full px-2.5 text-xs font-medium ${node.is_active ? "bg-success/10 text-success" : "bg-secondary text-muted-foreground"}`}>
          {node.is_active ? t("Admin.Categories.statusActive") : t("Admin.Categories.statusHidden")}
        </span>
      </td>
      <td data-label="" className="px-4 py-2">
        <div className="flex flex-wrap items-center justify-end gap-1">
          <button type="button" disabled={!h.canReorder || index === 0} onClick={() => h.onMove(node, siblings, -1)}
            aria-label={name("Admin.Categories.moveUp")} title={h.canReorder ? undefined : t("Admin.Categories.orderWhileSearching")} className={iconBtn}>
            <ArrowUp size={15} aria-hidden="true" />
          </button>
          <button type="button" disabled={!h.canReorder || index === siblings.length - 1} onClick={() => h.onMove(node, siblings, 1)}
            aria-label={name("Admin.Categories.moveDown")} title={h.canReorder ? undefined : t("Admin.Categories.orderWhileSearching")} className={iconBtn}>
            <ArrowDown size={15} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => h.onToggle(node)} aria-label={name(node.is_active ? "Admin.Categories.toggleHidden" : "Admin.Categories.toggleActive")} className={iconBtn}>
            {node.is_active ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
          </button>
          {!isSub && (
            <button type="button" onClick={() => h.onAddSub(node)} title={t("Admin.Categories.addSubcategory")}
              aria-label={`${t("Admin.Categories.addSubcategory")} ${title}`} className={iconBtn}>
              <Plus size={15} aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={() => h.onEdit(node)} aria-label={`${t("Admin.Common.edit")} ${title}`} className={iconBtn}>
            <Pencil size={15} aria-hidden="true" />
          </button>
          {h.canDelete && (
            <button type="button" onClick={() => h.onDelete(node)} aria-label={`${t("Admin.Common.delete")} ${title}`}
              className={dButtonVariants({ variant: "quietDanger", size: "iconRow" })}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

/** A main category's row and its subcategories' rows (S12c: order arrows, Aktiv/Gizli, counts, missing names). */
export function CategoryRows({ node, siblings, index, h }: { node: CategoryNode; siblings: CategoryNode[]; index: number; h: RowHandlers }) {
  return (
    <>
      <Row node={node} siblings={siblings} index={index} isSub={false} h={h} />
      {node.subcategories.map((sub, i) => (
        <Row key={sub.id} node={sub} siblings={node.subcategories} index={i} isSub h={h} />
      ))}
    </>
  );
}
